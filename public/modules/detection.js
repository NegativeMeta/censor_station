import { state } from "./store.js";
import { t } from "./i18n.js";
import { desktop } from "./runtime.js";
import { mergeDetections } from "./review.js";

export function createDetection({
  $, setNotice, updateSingleModeUi, startAnalysisProgress, startAnalysisStep,
  updateAnalysisProgress, finishAnalysisProgress, selectedClasses, renderQueue,
  queueAnalysisTargets, renderLayers, loadImage, currentFile, drafts, showFile, draw,
  applyStyleDefaults, syncControls, inheritGlobalSettings, canvasToBlob, blobToDataUrl
}) {
  /** Analyze one queue entry: the image currently shown in the editor. */
  async function detectCurrent() {
    const item = currentFile();
    const index = state.current;
    if (!item || state.analysis.active || state.unloading) return;
    startAnalysisProgress(1);
    updateSingleModeUi();
    setNotice(t("notice.analyzingImage"));
    try {
      startAnalysisStep(1, 0);
      await detectFile(item);
      updateAnalysisProgress(1, 1);
      // Re-open the analyzed frame so the canvas paints the full result, not
      // the previous image/layer selection.
      await showFile(index);
      renderQueue();
      setNotice(state.analysis.cancelRequested ? t("analysis.cancelledCurrent") : t("notice.analysisImageDone"));
    } catch (error) {
      setNotice(error.message, "error");
    } finally {
      finishAnalysisProgress();
      updateSingleModeUi();
    }
  }

  async function detectAll() {
    if (!state.files.length || state.analysis.active || state.unloading) return;
    const selectedCount = [...state.queueSelection].filter((index) => state.files[index]).length;
    const useSelection = selectedCount > 1;
    const targets = queueAnalysisTargets();
    const total = targets.length;
    startAnalysisProgress(total);
    updateSingleModeUi();
    setNotice(t(useSelection ? "queue.analyzingSelection" : state.singleMode ? "notice.analyzingImage" : "notice.analyzing", { count: total }));
    const failures = [];
    let cancelled = false;
    try {
      let done = 0;
      for (const index of targets) {
        const item = state.files[index];
        startAnalysisStep(done + 1, done);
        try {
          await detectFile(item, { throwOnError: true });
        } catch (error) {
          failures.push({ item, error });
        }
        done += 1;
        // Follow the analysis: every censored frame jumps into the canvas so the
        // user watches each result appear, instead of staring at a stale frame
        // until the batch ends. Frames without detections stay in the queue.
        if (item.detections.length) {
          await showFile(index);
        } else if (state.current === index) {
          state.selected = -1;
          renderLayers();
          syncControls();
          draw();
        }
        renderQueue();
        updateAnalysisProgress(done, done);
        if (state.analysis.cancelRequested && done < total) {
          cancelled = true;
          break;
        }
      }
      for (const [gifId, record] of state.gifs) {
        const frames = state.files.filter((item) => item.kind === "gif-frame" && item.gifId === gifId);
        record.analyzed = frames.length > 0 && frames.every((frame) => frame.analyzed);
      }
      // Show the image the user was reviewing, or the first analyzed target
      // when the batch came from a queue selection. This repaints the canvas
      // with the AI masks instead of leaving the previous frame visible.
      const focus = targets.includes(state.current)
        ? state.current
        : targets.find((index) => state.files[index]?.analyzed) ?? (state.current >= 0 ? state.current : targets[0]);
      if (focus >= 0 && focus < state.files.length) await showFile(focus);
      for (const { item, error } of failures) console.warn(`Could not analyze ${item.name}.`, error);
      setNotice(cancelled
        ? t("analysis.cancelled", { completed: done })
        : failures.length
        ? t("queue.analysisPartial", { updated: total - failures.length, failed: failures.length })
        : useSelection
          ? t("queue.selectionAnalysisDone", { count: total })
          : t(state.singleMode ? "notice.analysisImageDone" : "notice.analysisDone"));
    } catch (error) {
      setNotice(error.message, "error");
    } finally {
      finishAnalysisProgress();
      updateSingleModeUi();
    }
  }

  /** Raw detector call shared by full analysis and selected-queue analysis.
   *  Returns normalized detection objects without touching queue state. */
  async function fetchDetections(image, { threshold, maskThreshold, classes } = {}) {
    const scanLevel = Number($("scan-level")?.value) || 2;
    const detailed = scanLevel >= 2;
    const aggressive = scanLevel >= 3;
    let result;
    const webDetector = window.__censorStationWebDetector;
    if (webDetector?.isAvailable()) {
      try {
        const output = await webDetector.detect(image, { threshold, classes, maskThreshold, detailed, aggressive, diagnostics: detailed });
        if (detailed && output.topScores?.length) console.info(`[CensorStation] ${output.tiles} tiles · ${output.refined} zoom · ${output.quadrants} cuadrantes · ${output.detections.length} capas:`, output.report, "· crudas:", output.topScores);
        result = { ok: true, detections: output.detections };
      } catch (webError) {
        if (!desktop) throw webError;
        console.warn("Browser detector unavailable; falling back to the local server.", webError);
      }
    }
    if (!result) {
      if (!desktop) throw new Error("El detector del navegador no pudo cargar el modelo ONNX. Revisa la conexión o el modelo configurado.");
      const blob = await new Promise((resolve) => canvasToBlob(image, resolve));
      const dataUrl = await blobToDataUrl(blob);
      result = await desktop.detect({ dataUrl, mime: blob.type, threshold, classes, detailed, aggressive });
    }
    return (result.detections || []).map((detection) => inheritGlobalSettings(applyStyleDefaults({
      polygon: detection.polygon || [],
      mode: state.defaultMode || "pixelate",
      padding: Number($("padding").value),
      maskInset: Number($("mask-inset").value),
      source: "auto",
      class: detection.class,
      score: detection.score,
      brushEdits: [],
      visible: true,
    }, state.defaultMode || "pixelate")));
  }

  async function detectFile(item, { throwOnError = false } = {}) {
    await loadImage(item);
    try {
      const detected = await fetchDetections(item.image, {
        threshold: Number($("threshold").value) / 100,
        maskThreshold: Number($("mask-threshold").value) / 100,
        classes: selectedClasses(),
      });
      item.detections = mergeDetections(item.detections, detected);
      drafts.changed(item);
    } catch (error) {
      if (throwOnError) throw error;
      if (!item.analyzed) setNotice(t("notice.detectorUnavailable", { message: error.message }), "error");
    }
    item.analyzed = true;
  }

  return { detectCurrent, detectAll };
}
