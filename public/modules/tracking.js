import { trackingPlan } from "./trackingPlan.js";
import { state } from "./store.js";
import { polygonArea } from "./geometry.js";
import { t } from "./i18n.js";
import { propagateWithSam2 } from "./sam2.js";
import { createFrameReader, trackFast } from "./fastTracking.js";
import { pickResumeFrame } from "./resume.js";
import { rememberFrame, markTrackingFailed, resolveTrackingLoss,
  collectSupersededTrackingLayers, removeSupersededTrackingLayers, undoLastPropagation } from "./history.js";

export function createTracking({
  $, setNotice, updateSingleModeUi, renderQueue, selectQueueItem, renderLayers,
  loadTrackingImage, currentFile, drafts, showFile, draw,
  snapLayerToDetections, maskAgreesWithDetections, paintBounds, createMaskCanvas,
  createManualLayer, syncControls, inheritGlobalSettings
}) {
  function syncTrackingControls() {
    const panel = $("tracking-controls");
    if (!panel) return;
    const item = currentFile();
    state.tracking.history = state.tracking.history.filter((batch) => state.files.some((file) => file.gifId === batch.gifId));
    const frames = state.files.filter((file) => file.kind === "gif-frame" && file.gifId === item?.gifId);
    panel.hidden = !state.tracking.available || item?.kind !== "gif-frame" || frames.length < 2;
    const gifChanged = state.tracking.gifId !== item?.gifId;
    if (gifChanged) {
      state.tracking.gifId = item?.gifId;
      $("tracking-start").value = String((item?.frameIndex ?? frames[0]?.frameIndex ?? 0) + 1);
      $("tracking-end").value = String((frames.at(-1)?.frameIndex ?? 0) + 1);
    }
    const frameKey = item?.kind === "gif-frame" ? `${item.gifId}:${item.frameIndex}` : "";
    if (state.tracking.frameKey !== frameKey) {
      state.tracking.frameKey = frameKey;
      if (item?.kind === "gif-frame") $("tracking-start").value = String(item.frameIndex + 1);
    }
    const max = (frames.at(-1)?.frameIndex ?? 0) + 1;
    $("tracking-start").max = $("tracking-end").max = String(max);
    const hasPropagation = state.tracking.history.some(batch => batch.gifId === item?.gifId);
    const selected = item?.detections[state.selected];
    const hasSelectedLayer = Boolean(selected);
    const key = $("tracking-keyframe");
    key.disabled = !selected?.trackingId || state.tracking.active;
    key.checked = Boolean(selected?.keyframe || (selected?.trackKey && !selected.trackingId));
    $("tracking-all").disabled = state.tracking.active;
    const sam = window.__censorStationSam2?.status?.();
    const detector = window.__censorStationWebDetector;
    const device = value => value === "webgpu" ? "WebGPU" : value === "wasm" ? "CPU" : t("tracking.idle");
    $("sam-status").textContent = device(sam?.device);
    $("onnx-status").textContent = device(detector?.runtime);
    const mode = trackingMode();
    const modeLocked = state.unloading || state.tracking.active || state.analysis.active || state.interactiveTracking.active;
    $("tracking-mode").disabled = modeLocked;
    $("tracking-all").closest("details").hidden = mode === "interactive";
    $("tracking-direction").disabled = modeLocked || mode === "interactive";
    $("tracking-snap").closest("label").hidden = mode === "fixed" || mode === "interactive";
    $("tracking-undo").disabled = state.tracking.active || !hasPropagation || state.interactiveTracking.active;
    const interactiveAvailable = Boolean(item?.image) && !state.tracking.active && !state.analysis.active;
    if ($("tracking-interactive-start")) {
      $("tracking-interactive-start").disabled = mode !== "interactive"
        ? !hasSelectedLayer || state.tracking.active || state.analysis.active || state.interactiveTracking.active
        : !interactiveAvailable || state.interactiveTracking.active;
    }
    if ($("tracking-interactive-stop")) $("tracking-interactive-stop").disabled = !state.interactiveTracking.active;
    if ($("tracking-skip")) $("tracking-skip").disabled = !state.interactiveTracking.active;
    // Skip and Stop belong to the interactive pass. In automatic mode (and in
    // fixed position, which never stops on its own) they would sit there doing
    // nothing, so they are not shown at all.
    const interactiveMode = mode === "interactive";
    if ($("tracking-skip")) $("tracking-skip").hidden = !interactiveMode;
    if ($("tracking-interactive-stop")) $("tracking-interactive-stop").hidden = !interactiveMode;
  }

  /**
   * The bar only ever grows with frames that really produced a layer, and it
   * freezes where the run stopped instead of running to the end of the range.
   */
  function setTrackingProgress(done, total, state = "running") {
    const meter = $("tracking-meter");
    if (!meter) return;
    const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
    meter.dataset.state = state;
    meter.style.setProperty("--progress", String(ratio));
    // No frame numbers on purpose: the bar already says how far it got, and the
    // panel below names the frame the user has to repaint.
    const label = state === "stopped" ? "tracking.meterStopped" : state === "done" ? "tracking.meterDone" : "tracking.meterRunning";
    const text = $("tracking-progress-text");
    if (text) text.textContent = t(label);
    void done;
    void total;
  }


  function stopReasonText(reason) {
    // SAM 2 names its stops "scene"/"score"/"mask"; the flow tracker spells them
    // out. One summary vocabulary for both.
    if (reason === "scene-change" || reason === "scene") return t("tracking.reasonScene");
    if (reason === "low-confidence" || reason === "score") return t("tracking.reasonWeak");
    if (reason === "no-mask" || reason === "mask") return t("tracking.reasonNoMask");
    if (reason === "elsewhere") return t("tracking.reasonElsewhere");
    return "";
  }

  /**
   * The sentence that explains a SAM 2 stop, in the frame numbering the UI uses.
   * One function for the live notice and for the summary: the reason used to be
   * shown in a notice that the summary overwrote a line later, so a run that
   * produced nothing only said "SAM 2 returned no layers".
   */
  function sam2StopText(stop) {
    // One generic sentence: which guard fired is diagnosis, and the console has
    // it. The user only needs the frame and what to do next.
    return t("tracking.sam2Stopped", { frame: stop.frame + 1 });
  }

  /**
   * A run that stopped on a one-frame flash has to restart on the clean frame
   * after it: seeding on the flash makes the next frame look like a cut, so the
   * repaint could never propagate. Signatures come from the SAM 2 engine, which
   * already owns the frame sampler and the scene threshold.
   */
  async function trackingResumeFrame(family, broken) {
    const sam2 = window.__censorStationSam2;
    if (!sam2?.signature || !sam2?.sameScene) return broken;
    const index = family.indexOf(broken);
    if (index <= 0 || index >= family.length - 1) return broken;
    try {
      const [before, here, after] = await Promise.all(
        [family[index - 1], broken, family[index + 1]]
          .map(async (frame) => sam2.signature(await loadTrackingImage(frame))),
      );
      const pick = pickResumeFrame({ index, length: family.length, before, here, after, sameScene: sam2.sameScene });
      return family[pick] || broken;
    } catch {
      // An unreadable neighbour is no reason to send the user to another frame.
      return broken;
    }
  }

  function yieldTrackingStep() {
    // requestAnimationFrame is paused in background tabs, which used to freeze
    // propagation until the user returned. Race it with a timer so tracking can
    // continue (at a throttled browser rate) while the tab is hidden.
    return new Promise((resolve) => {
      let settled = false;
      let timer = 0;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      timer = setTimeout(finish, 100);
      if (document.visibilityState === "visible") requestAnimationFrame(finish);
    });
  }


  function normalizeTrackingRange(item, frames) {
    let start = Number($("tracking-start").value) - 1;
    let end = Number($("tracking-end").value) - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
    // The previous pass advances the start field to the frame it reached. If the
    // user edits one of those propagated layers and runs again, include the
    // current frame again instead of rejecting the range.
    if (start > item.frameIndex) {
      start = item.frameIndex;
      $("tracking-start").value = String(start + 1);
    }
    if (end < item.frameIndex) {
      end = item.frameIndex;
      $("tracking-end").value = String(end + 1);
    }
    if (start > end || start < frames[0].frameIndex || end > frames.at(-1).frameIndex) return null;
    return { start, end };
  }

  function readTrackingRange(frames) {
    if (!frames.length) return null;
    let start = Number($("tracking-start").value) - 1;
    let end = Number($("tracking-end").value) - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
    start = Math.max(start, frames[0].frameIndex);
    end = Math.min(end, frames.at(-1).frameIndex);
    if (start > end) return null;
    return { start, end };
  }


  // Frames of the same clip share dimensions. Pass URLs through so SAM only
  // decodes the frame it is about to process, even when the chunk is large.
  function sam2FrameReader(image) {
    const { naturalWidth, naturalHeight } = image;
    const scale = Math.min(1, 1280 / Math.max(1, naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));
    return frame => ({ width, height, scale, image: frame.image || frame.url });
  }

  function layerHasArea(layer) {
    // Mirrors tools/python/tracking.py rasterize(): brush dabs always paint,
    // a polygon only does when it is not blanked and actually encloses an area.
    if (layer?.brushEdits?.some(edit => edit.mode === "add")) return true;
    if (layer?.manualBlank) return false;
    return polygonArea(layer?.polygon || []) > 1;
  }

  function sam2EncodeMask(layer, meta) {
    // Seed SAM 2 from the traced geometry, not the censor margin: painting the
    // layer's padding into the seed starts the tracker already inflated.
    const seedLayer = { ...layer, padding: 0 };
    return createMaskCanvas(seedLayer, meta.width, meta.height, meta.scale);
  }

  async function postSam2(body, shots) {
    // One implementation for every mode: SAM 2 runs in this tab, on the GPU when
    // the browser has WebGPU and on the CPU otherwise.
    const browser = window.__censorStationSam2;
    if (browser) {
      const result = await browser.propagate(body, shots);
      if (!result?.polygons) throw new Error("SAM 2 en el navegador no devolvió máscaras.");
      // The engine may drop from the GPU to the CPU while it runs, so the device
      // is read after the work instead of assumed before it.
      const sam2State = browser.status?.() || {};
      if (sam2State.device) {
        state.sam2 = { ...state.sam2, device: sam2State.device };
        document.documentElement.dataset.sam2 = JSON.stringify(state.sam2);
      }
      if (sam2State.note) setNotice(t("tracking.sam2Wasm"), "warn");
      // The tracker stops instead of dragging a mask that left the subject, and
      // says which of the two reasons fired: the scene changed, or the mask moved.
      const stop = sam2State.stoppedAt;
      if (stop) setNotice(sam2StopText(stop), "warn");
      // The caller needs the reason even when the chunk produced nothing usable.
      return stop ? { ...result, stop } : result;
    }
    throw new Error("SAM 2 no está disponible en este navegador.");
  }

  async function propagateSelectedLayer() {
    const item = currentFile();
    const source = item?.detections[state.selected];
    if (state.unloading || !source || item.kind !== "gif-frame" || state.tracking.active || state.analysis.active) return;
    const sources = $("tracking-all").checked
      ? item.detections.filter(layer => layer.visible !== false && layerHasArea(layer))
      : [source];
    if (!sources.length) { setNotice(t("tracking.empty"), "error"); return; }
    const frames = state.files.filter((file) => file.kind === "gif-frame" && file.gifId === item.gifId).sort((a, b) => a.frameIndex - b.frameIndex);
    const range = normalizeTrackingRange(item, frames);
    if (!range) { setNotice(t("tracking.range"), "error"); return; }
    const { start, end } = range;
    const method = trackingMode() === "fixed" ? "fixed" : "motion";
    const fast = method === "motion" && trackingMode() === "fast";
    const direction = $("tracking-direction").value;
    const snapDetections = method === "motion" && ($("tracking-snap")?.checked ?? true);
    const paths = [];
    if (direction !== "backward") paths.push(frames.filter((frame) => frame.frameIndex > item.frameIndex && frame.frameIndex <= end));
    if (direction !== "forward") paths.push(frames.filter((frame) => frame.frameIndex < item.frameIndex && frame.frameIndex >= start).reverse());
    const plan = trackingPlan(item, sources, paths);
    const total = plan.reduce((count, pass) => count + pass.targets.length, 0);
    if (!total) { setNotice(t("tracking.range"), "error"); return; }
    const group = { gifId: item.gifId, passes: [] };
    state.tracking.active = true;
    state.tracking.cancel = false;
    const dialog = $("tracking-dialog");
    $("tracking-cancel").disabled = false;
    setTrackingProgress(0, total);
    dialog.showModal();
    syncTrackingControls();
    let done = 0;
    let failure = "";
    let stopReason = "";
    let resumeFrame = null;
    let batch = { stopped: [] };
    try {
      for (const pass of plan) {
        if (state.tracking.cancel) break;
        batch = await runPass(pass, { method, fast, snapDetections, frames, total, offset: done });
        if (batch.added.length || batch.stopped.length) group.passes.push(batch);
        done += batch.added.length;
        failure = batch.failure;
        stopReason = batch.stopReason;
        if (failure || batch.stopped.length) break;
      }
    } catch (error) {
      failure = t("tracking.error", { message: error.message });
    } finally {
      state.tracking.active = false;
      setTrackingProgress(done, total, failure || batch.stopped.length || state.tracking.cancel ? "stopped" : "done");
      dialog.close();
      if (group.passes.length) {
        state.tracking.history.push(group);
        if (state.tracking.history.length > 20) state.tracking.history.shift();
        drafts.changed(item);
      }
    }
    // Land on the frame that broke: that is where the user has to paint, and
    // the banner only shows on the frame it belongs to. A one-frame flash is
    // the exception: seeding on it can never propagate, so the canvas moves to
    // the first frame of the settled scene.
    if (batch.stopped.length) {
      const [first] = batch.stopped;
      const family = frames.filter(frame => frame.frameIndex >= start && frame.frameIndex <= end);
      if (first.frameIndex < item.frameIndex) family.reverse();
      const resume = fast ? first : await trackingResumeFrame(family.length ? family : [first], first);
      resumeFrame = resume;
    }
    const stoppedFrames = batch.stopped.map((frame) => frame.frameIndex + 1).join(", ");
    // The summary is the whole message: one sentence with the count, the frame
    // the user has to repaint and what to do next. Which guard fired and how
    // many frames SAM 2 covered stay in the console, where a bug report finds
    // them without making the notice read like a stack trace.
    const summary = t(
      state.tracking.cancel ? "tracking.cancelled" : batch.stopped.length ? "tracking.renew" : "tracking.done",
      {
        count: done,
        frame: batch.stopped.length ? (resumeFrame || batch.stopped[0]).frameIndex + 1 : "",
      },
    );
    const sam2Note = batch.sam2Error ? ` ${t("tracking.sam2Failed", { message: batch.sam2Error })}`
      : batch.sam2Info ? ` ${batch.sam2Info}` : "";
    console.info("[CensorStation] tracking stop:", stopReason || "none", stopReasonText(stopReason), "frames:", stoppedFrames || "-", "sam2:", batch.sam2 || 0);
    const message = failure || `${summary}${sam2Note}`;
    setNotice(message, failure ? "error" : "");
    renderQueue(); renderLayers(); syncControls(); draw(); updateSingleModeUi();
    const focus = trackingDestination({ resumeFrame, frames, start, end, direction,
      complete: !failure && !state.tracking.cancel && done === total });
    const focusIndex = state.files.indexOf(focus);
    if (focusIndex >= 0 && focusIndex !== state.current) await selectQueueItem(focusIndex);
    if (resumeFrame) {
      // showFile updates the range on navigation. Keep the requested endpoint
      // so repainting a lost mask can continue the same pass.
      const backward = batch.stopped[0].frameIndex < item.frameIndex;
      $("tracking-start").value = String((backward ? start : resumeFrame.frameIndex) + 1);
      $("tracking-end").value = String((backward ? resumeFrame.frameIndex : end) + 1);
      syncTrackingControls();
    }
  }

  async function runPass({ item, source, targets }, { method, fast, snapDetections, frames, total, offset }) {
    const paths = [targets];
    const staleLayers = collectSupersededTrackingLayers(paths, source);
    const batch = { id: crypto.randomUUID(), gifId: item.gifId, trackKey: source.trackKey, added: [], stopped: [], before: new Map() };
    const seed = structuredClone(source);
    delete seed.keyframe;
    let done = offset;
    let failure = "";
    let stopReason = "";
    let currentTarget = null;
    let stopped = false;
    let sam2Stop = null;
    try {
      const image = await loadTrackingImage(item);
      const mask = createMaskCanvas(source, image.naturalWidth, image.naturalHeight, 1);
      if (!mask.getContext("2d").getImageData(0, 0, mask.width, mask.height).data.some((value, index) => index % 4 === 3 && value > 0)) {
        return { ...batch, failure: t("tracking.empty"), stopReason: "empty" };
      }
      // SAM 2 computes the range before the editor applies its layers.
      let sam2Layers = null;
      console.info("[CensorStation] tracking: method=", method, "sam2=", state.sam2);
      const readFrame = fast ? createFrameReader(image) : null;
      if (!fast && method === "motion" && state.sam2?.available) {
        try {
          sam2Layers = await propagateWithSam2({
            paths, seed, item,
            encodeFrame: sam2FrameReader(image),
            encodeMask: sam2EncodeMask,
            post: async (body, shots) => {
              const answer = await postSam2(body, shots);
              sam2Stop = answer?.stop || null;
              return answer;
            },
            isCancelled: () => state.tracking.cancel,
            onProgress: (count) => {
              setTrackingProgress(Math.min(offset + count, total), total);
            },
          });
        } catch (error) {
          console.warn("[CensorStation] SAM 2 detuvo el seguimiento.", error);
          batch.sam2Error = error?.message || String(error);
          sam2Layers = null;
        } finally {
          await window.__censorStationSam2?.finishTracking?.();
        }
        // Whatever the outcome, the reason travels with the batch: the console
        // line at the end names it, the user only gets the frame to repaint.
        if (sam2Layers && !sam2Layers.size && !state.tracking.cancel) {
          sam2Layers = null;
          // The engine knows why it produced nothing. Keep the reason and the
          // frame it stopped on: the run used to end here saying only "returned
          // no layers", with no frame marked and nowhere to continue from.
          const broken = sam2Stop ? frames.find((frame) => frame.frameIndex === sam2Stop.frame) : null;
          if (broken) {
            markTrackingFailed(broken, batch);
            batch.stopped.push(broken);
            stopReason = sam2Stop.reason || "";
          } else {
            batch.sam2Error ||= t("tracking.sam2Empty");
          }
        }
        console.info("[CensorStation] sam2 layers:", sam2Layers ? sam2Layers.size : 0, "of", total,
          sam2Stop ? `stop=${sam2Stop.reason}@${sam2Stop.frame}` : "stop=none");
        if (sam2Layers) batch.sam2 = sam2Layers.size;
      } else if (!fast && method === "motion") {
        batch.sam2Info = t("tracking.sam2Off");
      }
      // A failure is not a reason to run a different algorithm behind the user's
      // back: stop with the reason instead. A stop after SAM 2 already covered
      // part of the range still runs the loop: it is what turns those polygons
      // into layers.
      const skipFlow = Boolean(batch.sam2Error || (sam2Stop && !sam2Layers));
      if (batch.sam2Error) failure = t("tracking.sam2Failed", { message: batch.sam2Error });
      for (const path of paths) {
        if (skipFlow) break;
        let layer = structuredClone(seed);
        let previous = readFrame?.(image);
        for (const target of path) {
          if (state.tracking.cancel) break;
          currentTarget = target;
          const sam2Polygon = sam2Layers?.get(target.frameIndex);
          let result = null;
          if (method === "fixed") {
            // Fixed position: the outline the user drew is copied to every frame
            // in the range. Nothing is tracked, so nothing can be lost here.
            result = { tracked: true, confidence: 1, layer: structuredClone(seed) };
          } else if (fast) {
            const next = readFrame(await loadTrackingImage(target));
            if (state.tracking.cancel) break;
            result = trackFast(previous, next, layer, paintBounds(layer));
            previous = next;
          } else if (sam2Polygon?.length && !maskAgreesWithDetections(sam2Polygon, target, seed.class)) {
            // The mask reached a frame but landed somewhere the detector does not
            // see this object: that frame is not worth painting.
            markTrackingFailed(target, batch);
            batch.stopped.push(target);
            stopReason = "elsewhere";
            stopped = true;
            break;
          } else if (sam2Polygon?.length) {
            // The range was already propagated; this frame only becomes a layer.
            result = {
              tracked: true,
              confidence: 1,
              layer: {
                ...structuredClone(layer),
                polygon: sam2Polygon,
                brushEdits: [],
                // A painted layer is marked manualBlank, which tells the renderer
                // and the rasterizer to ignore its polygon. These layers are
                // polygon-driven, so the flag has to go or they censor nothing.
                manualBlank: false,
                trackingSeedArea: polygonArea(sam2Polygon),
              },
            };
          } else {
            // SAM 2 covers the whole range; a frame it could not follow has no
            // outline to draw and there is no second tracker to fall back to.
            markTrackingFailed(target, batch);
            batch.stopped.push(target);
            stopReason = sam2Stop?.reason || "no-mask";
            stopped = true;
            break;
          }
          if (!result.tracked) {
            markTrackingFailed(target, batch);
            batch.stopped.push(target);
            stopReason = result.reason || "";
            stopped = true;
            break;
          }
          done += 1;
          if (!sam2Layers) setTrackingProgress(done, total);
          layer = result.layer;
          if (snapDetections) {
            const snapped = snapLayerToDetections(layer, target);
            if (snapped) layer = { ...layer, polygon: snapped.polygon, brushEdits: snapped.brushEdits, trackingSnap: "detection", trackingSnapScore: snapped.score };
          }
          layer.trackingId = batch.id;
          layer.trackingConfidence = result.confidence;
          layer.trackingOrigin = item.frameIndex;
          const added = inheritGlobalSettings(structuredClone(layer));
          rememberFrame(target, batch);
          target.detections.push(added);
          resolveTrackingLoss(target, batch.trackKey);
          if (target.status !== "approved" && target.status !== "rejected") target.status = "edited";
          batch.added.push({ target, layer: added });
          currentTarget = null;
          // Yield even in fixed-position mode so cancel and progress can render.
          await yieldTrackingStep();
        }
        if (state.tracking.cancel || stopped) break;
      }
    } catch (error) {
      failure = t("tracking.error", { message: error.message });
      if (currentTarget && !batch.stopped.includes(currentTarget)) {
        markTrackingFailed(currentTarget, batch);
        batch.stopped.push(currentTarget);
      }
    } finally {
      removeSupersededTrackingLayers(staleLayers, batch);
    }
    batch.failure = failure;
    batch.stopReason = stopReason;
    return batch;
  }

  function trackingDestination({ resumeFrame, frames, start, end, direction, complete }) {
    if (resumeFrame) return resumeFrame;
    if (!complete) return null;
    // Both directions process the backward path last, but finish at the timeline end.
    const endpoint = direction === "backward" ? start : end;
    return frames.find(frame => frame.frameIndex === endpoint);
  }

  function isInteractiveGifFrame(item) {
    return Boolean(item?.kind === "gif-frame" && item.gifId && state.interactiveTracking.active && state.interactiveTracking.gifId === item.gifId);
  }

  function interactiveNextIndex() {
    const it = state.interactiveTracking;
    const item = currentFile();
    if (isInteractiveGifFrame(item)) {
      const family = state.files
        .filter((file) => file.kind === "gif-frame" && file.gifId === item.gifId)
        .sort((a, b) => a.frameIndex - b.frameIndex);
      const pos = family.findIndex((f) => f === item);
      if (pos < 0 || pos >= family.length - 1) return -1;
      // honor the configured end
      const next = family[pos + 1];
      if (!next || next.frameIndex > it.end) return -1;
      return state.files.indexOf(next);
    }
    // images sueltas: usar cola global
    if (state.current < state.files.length - 1) return state.current + 1;
    return -1;
  }

  function finishInteractiveTracking(messageKey) {
    const it = state.interactiveTracking;
    it.active = false;
    it.paintedThisGesture = false;
    $("tracking-interactive-start").disabled = false;
    $("tracking-interactive-stop").disabled = true;
    $("tracking-skip").disabled = true;
    syncTrackingControls();
    if (messageKey) setNotice(t(messageKey), "");
    renderQueue(); renderLayers(); syncControls(); draw(); updateSingleModeUi();
  }

  async function advanceInteractiveTracking() {
    const item = currentFile();
    if (!item) return;
    // mark edited
    const layer = item.detections[state.selected];
    if (layer && layerHasArea(layer) && item.status !== "approved" && item.status !== "rejected") {
      item.status = "edited";
    }
    const next = interactiveNextIndex();
    if (next < 0) {
      finishInteractiveTracking("tracking.interactiveDone");
      return;
    }
    await showFile(next);
    const nextItem = currentFile();
    // preparar capa vacía para pintar en el siguiente frame
    if (nextItem && !nextItem.detections.length) {
      createManualLayer(nextItem);
      renderLayers(); draw(); syncControls(); renderQueue();
    }
    setNotice(t("tracking.interactiveHint"), "");
  }

  function startInteractiveTracking() {
    const item = currentFile();
    if (!item?.image) return;
    const frames = item.kind === "gif-frame"
      ? state.files.filter((file) => file.kind === "gif-frame" && file.gifId === item.gifId)
      : state.files;
    if (frames.length < 1) { setNotice(t("tracking.range"), "error"); return; }
    const range = readTrackingRange ? readTrackingRange(frames) : null;
    let start = item.frameIndex ?? 0;
    let end = frames.length ? Math.max(...frames.map((f) => (f.frameIndex ?? state.files.indexOf(f)))) : start;
    if (item.kind === "gif-frame") {
      start = Number($("tracking-start").value) - 1;
      end = Number($("tracking-end").value) - 1;
      const fam = frames;
      const sFrame = fam.find((f) => f.frameIndex === start) || item;
      const eFrame = fam.find((f) => f.frameIndex === end) || fam[fam.length - 1];
      start = sFrame.frameIndex;
      end = eFrame.frameIndex;
    } else {
      start = state.current;
      end = state.files.length - 1;
    }
    state.interactiveTracking = { active: true, gifId: item.gifId, start, end, paintedThisGesture: false };
    $("tracking-interactive-start").disabled = true;
    $("tracking-interactive-stop").disabled = false;
    $("tracking-skip").disabled = false;
    syncTrackingControls();
    // asegurar capa en el frame actual si no hay
    if (!item.detections.length) { createManualLayer(item); renderLayers(); draw(); syncControls(); renderQueue(); }
    setNotice(t("tracking.interactiveStarted"), "");
  }

  function stopInteractiveTracking() {
    state.interactiveTracking.active = false;
    state.interactiveTracking.paintedThisGesture = false;
    $("tracking-interactive-start").disabled = false;
    $("tracking-interactive-stop").disabled = true;
    $("tracking-skip").disabled = true;
    syncTrackingControls();
    setNotice(t("tracking.interactiveStopped"), "");
    renderQueue(); renderLayers(); syncControls(); draw(); updateSingleModeUi();
  }

  function skipInteractiveFrame() {
    if (!state.interactiveTracking.active) return;
    const item = currentFile();
    drafts.changed(item);
    if (item && item.status !== "approved" && item.status !== "rejected") item.status = "pending";
    const next = interactiveNextIndex();
    if (next < 0) { finishInteractiveTracking("tracking.interactiveDone"); return; }
    showFile(next).then(() => {
      const ni = currentFile();
      if (ni && !ni.detections.length) { createManualLayer(ni); renderLayers(); draw(); syncControls(); renderQueue(); }
      setNotice(t("tracking.interactiveHint"), "");
    });
  }

  function undoPropagation() {
    const item = currentFile();
    if (state.tracking.active || item?.kind !== "gif-frame") return;
    const selected = item.detections[state.selected];
    undoLastPropagation(state.tracking.history, item.gifId);
    drafts.changed(item);
    state.selected = item.detections.includes(selected)
      ? item.detections.indexOf(selected) : Math.min(state.selected, item.detections.length - 1);
    renderQueue(); renderLayers(); syncControls(); draw(); updateSingleModeUi();
  }

  function trackingMode() {
    const mode = $("tracking-mode")?.value;
    return mode === "interactive" || mode === "fast" || mode === "fixed" ? mode : "auto";
  }

  function startTrackingFromMode() {
    if (trackingMode() !== "interactive") {
      return propagateSelectedLayer().catch((error) => setNotice(t("tracking.error", { message: error.message }), "error"));
    }
    return startInteractiveTracking();
  }

  $("tracking-interactive-start")?.addEventListener("click", () => startTrackingFromMode());
  $("tracking-keyframe").addEventListener("change", event => {
    const layer = currentFile()?.detections[state.selected];
    if (!layer?.trackingId) return;
    layer.keyframe = event.target.checked;
    drafts.changed();
  });
  $("tracking-mode")?.addEventListener("change", syncTrackingControls);
  $("tracking-interactive-stop")?.addEventListener("click", () => stopInteractiveTracking());
  $("tracking-skip")?.addEventListener("click", () => skipInteractiveFrame());
  $("tracking-undo")?.addEventListener("click", undoPropagation);
  for (const id of ["tracking-start", "tracking-end"]) $(id)?.addEventListener("input", syncTrackingControls);
  function cancelTracking() { state.tracking.cancel = true; $("tracking-cancel").disabled = true; }
  $("tracking-cancel")?.addEventListener("click", cancelTracking);
  $("tracking-dialog")?.addEventListener("cancel", (event) => { event.preventDefault(); cancelTracking(); });
  {
    // Every mode segments with SAM 2 running in this tab: there is no server
    // tracker to keep in step with it.
    state.tracking.available = true;
    state.tracking.server = false;
    const sam2State = window.__censorStationSam2?.status?.() || {};
    state.sam2 = { available: Boolean(window.__censorStationSam2), device: sam2State.device || "" };
    document.documentElement.dataset.sam2 = JSON.stringify(state.sam2);
    syncTrackingControls();
  }

  return { syncTrackingControls, advanceInteractiveTracking };
}
