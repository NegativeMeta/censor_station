import { state } from "./store.js";
import { t } from "./i18n.js";
import { desktop } from "./runtime.js";
import { exportWarnings } from "./review.js";

export function createOutput({
  setUiSignal, gifTools, gifRecordFor, $, setNotice, updateSingleModeUi, renderQueue,
  selectQueueItem, writableFolder, startFolderLoading, currentFile, drafts,
  flushSettingsProcessing, blobToDataUrl, dataUrlToBlob, createCensoredOutput,
  saveItem, moveNext, updateProgress, downloadBlob
}) {
  /** Modal progress dialog shared by every save path (single, batch, GIF). */
  function updateSaveLoading(done, total) {
    const suffix = Number.isFinite(total) && total > 0 ? ` / ${total}` : "";
    $("folder-loading-count").textContent = done + suffix + " " + t("save.imagesSaved");
  }
  async function withSaveLoading(name, total, action) {
    await startFolderLoading(name, { title: t("save.saving") });
    updateSaveLoading(0, total);
    try {
      return await action((done) => updateSaveLoading(done, total));
    } finally {
      $("folder-loading").close();
    }
  }

  async function confirmExport(items) {
    const ids = new Set(items.map(item => item.gifId).filter(Boolean));
    const warnings = exportWarnings(state.files, ids);
    if (!warnings.length) return true;
    const first = warnings.find(item => item.trackingLost) || warnings[0];
    if (window.confirm(t("review.export", {
      count: warnings.length, name: first.gifName, frame: first.frameIndex + 1,
    }))) return true;
    await selectQueueItem(state.files.indexOf(first));
    return false;
  }

  async function saveApprovedItems(checked = false) {
    const approved = state.files.filter((file) => file.status === "approved");
    if (!approved.length) { setNotice(t("notice.saveAtLeast")); return false; }
    if (!checked && !await confirmExport(approved)) return false;
    const label = approved.length === 1 ? approved[0].name : `${approved.length}`;
    try {
      return await withSaveLoading(label, approved.length, async (onOneSaved) => {
        let saved = 0;
        const savedGifIds = await saveApprovedGifFrames(approved, () => onOneSaved(++saved));
        const stillImages = approved.filter((file) => file.kind !== "gif-frame");
        if (stillImages.length) {
          if (!writableFolder(state.outputHandle) && !writableFolder(state.inputHandle) && stillImages.length > 1) {
            const archive = window.__censorStationArchive;
            if (!archive?.createZip) throw new Error("El empaquetador ZIP no está disponible.");
            const outputs = [];
            for (const item of stillImages) outputs.push(await createCensoredOutput(item));
            const zip = await archive.createZip(outputs);
            downloadBlob(zip, "censor-station-censored.zip");
          } else {
            for (const item of stillImages) {
              await saveItem(item);
              onOneSaved(++saved);
            }
          }
        }
        // GIFs assembled above already counted via savedGifIds callback; stills
        // counted inline. saved tracks every approved entry exactly once.
        void savedGifIds;
        setNotice(approved.length === 1 ? t("notice.savedOne") : t("notice.savedMany", { count: approved.length }));
        return true;
      });
    } catch (error) {
      setNotice(error.message, "error");
      return false;
    }
  }

  /** Reassemble every source GIF that has at least one approved frame. */
  async function saveApprovedGifFrames(approved, onOneSaved) {
    const byGif = new Map();
    for (const item of approved) {
      if (item.kind !== "gif-frame") continue;
      if (!byGif.has(item.gifId)) byGif.set(item.gifId, []);
      byGif.get(item.gifId).push(item);
    }
    const savedGifIds = [];
    for (const [gifId, items] of byGif) {
      const record = state.gifs.get(gifId);
      if (!record) continue;
      await assembleGif(record);
      savedGifIds.push(gifId);
      // One GIF counts as the sum of its approved frames toward the dialog.
      for (let index = 0; index < items.length; index++) onOneSaved?.();
    }
    return savedGifIds;
  }

  /** Build the final GIF: frames with layers go censored, the rest go untouched. */
  function renderGifTargetSize() {
    const value = Number($("gif-target-size").value);
    setUiSignal("gifTargetValue", value);
    $("gif-target-size-value").textContent = value ? `${value} MB` : t("gif.unlimited");
  }
  $("gif-target-size").addEventListener("input", renderGifTargetSize);
  renderGifTargetSize();

  async function assembleGif(record) {
    flushSettingsProcessing();
    const targetBytes = Number($("gif-target-size").value) * 1000000;
    const frames = [];
    for (const meta of record.frames) {
      const item = state.files.find((file) => file.kind === "gif-frame" && file.gifId === record.id && file.frameIndex === meta.index);
      if (item?.status === "approved" || (item?.detections?.length)) {
        const { blob } = await createCensoredOutput(item);
        frames.push({ index: meta.index, delay: meta.delay, file: meta.file || `frame-${String(meta.index).padStart(4, "0")}.png`, dataUrl: await blobToDataUrl(blob) });
      } else {
        frames.push({ index: meta.index, delay: meta.delay, file: meta.file || `frame-${String(meta.index).padStart(4, "0")}.png`, dataUrl: meta.dataUrl });
      }
    }
    let result = null;
    if (desktop) {
      try {
        result = await desktop.assemble({ loop: record.loop, quality: 90, targetBytes, frames });
        result = { ...result, blob: dataUrlToBlob(result.dataUrl) };
      } catch (serverError) {
        console.warn("Server GIF assembly unavailable; using the browser encoder.", serverError);
        result = null;
      }
    }
    if (!result) {
      const tools = gifTools();
      if (!tools?.encodeGif) throw new Error("El ensamblador GIF no está disponible.");
      let best = null;
      let attempts = 0;
      const encode = async (width) => {
        const height = Math.max(1, Math.round(record.height * width / record.width));
        const encodeFrames = [];
        for (const frame of frames) {
          encodeFrames.push({ ...(await frameDataUrlToRgba(frame.dataUrl, width, height)), delay: frame.delay, index: frame.index });
        }
        encodeFrames.sort((a, b) => a.index - b.index);
        let blob = null;
        let encoder = "gifenc";
        if (tools.encodeGifski) {
          try {
            blob = await tools.encodeGifski(encodeFrames, { width, height, loop: record.loop, quality: 90 });
            encoder = "gifski-wasm";
          } catch (gifskiError) {
            console.warn("gifski-wasm no disponible; usando gifenc.", gifskiError);
          }
        }
        if (!blob) blob = tools.encodeGif(encodeFrames, { width, height, loop: record.loop });
        attempts += 1;
        if ((!targetBytes || blob.size <= targetBytes) && (!best || blob.size > best.blob.size)) best = { blob, width, height, encoder };
        await new Promise((resolve) => requestAnimationFrame(resolve));
        return blob.size;
      };
      const originalSize = await encode(record.width);
      if (targetBytes && originalSize > targetBytes) {
        await encode(1);
        let low = 2, high = record.width - 1;
        while (low <= high && attempts < 12) {
          const width = Math.floor((low + high) / 2);
          const size = await encode(width);
          if (size <= targetBytes) low = width + 1;
          else high = width - 1;
        }
      }
      if (!best) throw new Error(t("gif.tooLarge"));
      result = { ...best, attempts };
    }
    if (targetBytes && result.blob.size > targetBytes) throw new Error(t("gif.tooLarge"));
    await writeGifOutput(record, result.blob);
    const encoder = result.encoder || "desconocido";
    $("gif-export-result").textContent = `${record.name}: ${result.width} × ${result.height} · ${(result.blob.size / 1000000).toFixed(2)} MB · ${encoder}`;
    console.info(`[CensorStation] ${record.name}: GIF ensamblado con ${encoder} (${(result.blob.size / 1000000).toFixed(2)} MB)`);
    record.savedEncoder = result.encoder;
  }

  function frameDataUrlToRgba(dataUrl, width, height) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try {
          const canvasElement = document.createElement("canvas");
          canvasElement.width = width || image.naturalWidth;
          canvasElement.height = height || image.naturalHeight;
          const context = canvasElement.getContext("2d", { willReadFrequently: true });
          context.imageSmoothingQuality = "high";
          context.drawImage(image, 0, 0, canvasElement.width, canvasElement.height);
          resolve({ rgba: new Uint8ClampedArray(context.getImageData(0, 0, canvasElement.width, canvasElement.height).data) });
        } catch (error) { reject(error); }
      };
      image.onerror = () => reject(new Error("No se pudo leer un frame del GIF."));
      image.src = dataUrl;
    });
  }

  async function writeGifOutput(record, blob) {
    const name = `${record.name.replace(/\.[^.]+$/, "")}_censored.gif`;
    if (writableFolder(state.outputHandle) || writableFolder(state.inputHandle)) {
      const directory = state.outputHandle || await state.inputHandle.getDirectoryHandle("censored", { create: true });
      const handle = await directory.getFileHandle(name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
    } else {
      downloadBlob(blob, name);
    }
  }

  $("approve").addEventListener("click", async () => {
    const item = currentFile();
    if (!item) return;
    item.status = "approved";
    drafts.changed(item);
    renderQueue();
    updateProgress();
    const hasPendingImages = state.files.some((file) => file.status !== "approved" && file.status !== "rejected");
    if (!hasPendingImages) {
      if (window.confirm(t("notice.reviewComplete"))) await saveApprovedItems();
      else setNotice(t("notice.saveLater"));
    }
    await moveNext();
  });
  $("save-all").addEventListener("click", () => saveApprovedItems());
  $("approve-all").addEventListener("click", async () => {
    if (state.analysis.active) return;
    const pending = state.files.filter((file) => file.status !== "approved" && file.status !== "rejected");
    if (!pending.length) return;
    if (!await confirmExport(state.files.filter(file => file.status !== "rejected"))) return;
    // Mark everything approved in one step, then run the normal save flow
    // immediately (per user choice: approve + save now, no second click).
    for (const file of pending) {
      file.status = "approved";
      drafts.changed(file);
    }
    renderQueue();
    updateProgress();
    updateSingleModeUi();
    await saveApprovedItems(true);
  });
  $("save-single").addEventListener("click", async () => {
    const item = currentFile();
    if (!item) return;
    if (!await confirmExport([item])) return;
    try {
      const record = gifRecordFor(item);
      const label = record ? record.name : item.name;
      await withSaveLoading(label, 1, async (onOneSaved) => {
        if (record) {
          await assembleGif(record);
        } else {
          await saveItem(item);
        }
        item.status = "approved";
        drafts.changed(item);
        renderQueue();
        onOneSaved(1);
        setNotice(t("notice.savedOne"));
      });
    } catch (error) {
      setNotice(error.message, "error");
    }
  });

  return { renderGifTargetSize };
}
