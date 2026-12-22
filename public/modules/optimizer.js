import { state } from "./store.js";
import { t } from "./i18n.js";
import { desktop } from "./runtime.js";

export function createOptimizer({
  $, optimizerOriginalCanvas, optimizerOptimizedCanvas, escapeHtml, pickFolder,
  writableFolder, startFolderLoading, mimeFromName, blobToDataUrl, dataUrlToBlob,
  readImageFolder, downloadBlob
}) {
  function optimizerCurrentFile() { return state.optimizer.files[state.optimizer.current]; }
  function setOptimizerNotice(message, type = "") { const notice = $("optimizer-notice"); notice.textContent = message; notice.className = `notice ${type}`.trim(); }
  function clearOptimizerNotice() { $("optimizer-notice").className = "notice hidden"; }
  function makeOptimizerFile(file) { return { file, name: file.name, url: URL.createObjectURL(file), image: null, optimizedBlob: null, optimizedImage: null, optimizedUrl: "", optimizedSize: 0, optimizedMime: "", optimizedExtension: "" }; }
  function formatBytes(bytes) { if (!bytes) return "—"; if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`; return `${(bytes / 1024 / 1024).toFixed(2)} MB`; }
  function optimizerStatus(item) { return item.optimizedBlob ? t("optimizer.ready") : t("optimizer.pending"); }
  function renderOptimizerQueue() {
    const list = $("optimizer-file-list");
    $("optimizer-count").textContent = String(state.optimizer.files.length);
    if (!state.optimizer.files.length) { list.className = "queue-list empty-state"; list.textContent = t("optimizer.empty"); return; }
    list.className = "queue-list";
    list.innerHTML = state.optimizer.files.map((file, index) => `
      <div class="queue-item ${index === state.optimizer.current ? "active" : ""}" data-optimizer-index="${index}">
        <img class="queue-thumb" src="${file.url}" alt="" />
        <div><div class="queue-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</div><div class="queue-status ${file.optimizedBlob ? "approved" : ""}">${optimizerStatus(file)}</div></div>
      </div>`).join("");
    list.querySelectorAll("[data-optimizer-index]").forEach((item) => item.addEventListener("click", () => showOptimizerFile(Number(item.dataset.optimizerIndex))));
  }

  async function loadOptimizerImage(item) {
    if (item.image) return item.image;
    const image = new Image();
    image.src = item.url;
    await image.decode();
    item.image = image;
    return image;
  }

  function drawOptimizerCanvas(target, image) {
    const frame = target.parentElement;
    const ratio = Math.min((frame.clientWidth - 18) / image.naturalWidth, (frame.clientHeight - 28) / image.naturalHeight, 1);
    target.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    target.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    target.getContext("2d").clearRect(0, 0, target.width, target.height);
    target.getContext("2d").drawImage(image, 0, 0, target.width, target.height);
    target.hidden = false;
  }

  function canvasBlob(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error(`El navegador no puede codificar ${mime}.`)), mime, quality);
    });
  }

  function optimizerOutputDetails(item, requestedFormat, lossless) {
    const sourceExtension = item.name.split(".").pop().toLowerCase();
    const sourceFormat = sourceExtension === "jpg" || sourceExtension === "jpeg" ? "jpeg" : ["png", "webp"].includes(sourceExtension) ? sourceExtension : "webp";
    const format = lossless ? "png" : requestedFormat === "original" ? sourceFormat : requestedFormat;
    return format === "png" ? { format, mime: "image/png", extension: ".png" }
      : format === "jpeg" ? { format, mime: "image/jpeg", extension: ".jpg" }
        : { format: "webp", mime: "image/webp", extension: ".webp" };
  }

  async function optimizeInBrowser(item) {
    const image = await loadOptimizerImage(item);
    const output = document.createElement("canvas");
    output.width = image.naturalWidth;
    output.height = image.naturalHeight;
    const context = output.getContext("2d");
    const details = optimizerOutputDetails(item, $("optimizer-format").value, $("optimizer-lossless").checked);
    const sourceMime = item.file.type || mimeFromName(item.name);
    if (details.format === "jpeg" && ["image/png", "image/gif", "image/webp"].includes(sourceMime)) {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, output.width, output.height);
    }
    context.drawImage(image, 0, 0);
    const quality = Math.min(95, Math.max(1, Number($("optimizer-quality").value))) / 100;
    let blob = await canvasBlob(output, details.mime, details.format === "png" ? undefined : quality);
    let mime = details.mime;
    let extension = details.extension;
    if ($("optimizer-lossless").checked && details.format === "png" && sourceMime === "image/png" && blob.size >= item.file.size) {
      blob = item.file;
      mime = "image/png";
      extension = ".png";
    }
    return { blob, mime, extension };
  }

  async function optimizeWithServer(item) {
    if (!desktop) throw new Error("El optimizador del servidor no está disponible en la versión web.");
    const sourceDataUrl = await blobToDataUrl(item.file);
    const result = await desktop.optimize({
      dataUrl: sourceDataUrl,
      mime: item.file.type || mimeFromName(item.name),
      format: $("optimizer-format").value,
      quality: Number($("optimizer-quality").value),
      lossless: $("optimizer-lossless").checked,
    });
    return { blob: dataUrlToBlob(result.dataUrl), mime: result.mime, extension: result.extension };
  }

  async function refreshOptimizerPreview() {
    const item = optimizerCurrentFile();
    if (!item) { updateOptimizerStats(); return; }
    const token = ++state.optimizer.previewToken;
    const image = await loadOptimizerImage(item);
    drawOptimizerCanvas(optimizerOriginalCanvas, image);
    $("optimizer-empty-preview").hidden = true;
    try {
      let result;
      try {
        result = await optimizeInBrowser(item);
      } catch (browserError) {
        if (!desktop) throw browserError;
        console.warn("Browser optimizer unavailable; falling back to the local server.", browserError);
        result = await optimizeWithServer(item);
      }
      const blob = result.blob;
      if (token !== state.optimizer.previewToken) return;
      item.optimizedBlob = blob;
      item.optimizedSize = blob.size;
      item.optimizedMime = result.mime;
      item.optimizedExtension = result.extension;
      if (item.optimizedUrl) URL.revokeObjectURL(item.optimizedUrl);
      item.optimizedUrl = URL.createObjectURL(blob);
      const optimizedImage = new Image();
      optimizedImage.src = item.optimizedUrl;
      await optimizedImage.decode();
      item.optimizedImage = optimizedImage;
      drawOptimizerCanvas(optimizerOptimizedCanvas, optimizedImage);
      renderOptimizerQueue();
      updateOptimizerStats();
    } catch (error) {
      if (token === state.optimizer.previewToken) setOptimizerNotice(t("optimizer.error", { name: item.name, message: error.message }), "error");
    }
  }

  function updateOptimizerStats() {
    const item = optimizerCurrentFile();
    if (!item) {
      $("optimizer-original-size").textContent = "—";
      $("optimizer-optimized-size").textContent = "—";
      $("optimizer-reduction").textContent = "—";
      $("optimizer-dimensions").textContent = "—";
      return;
    }
    $("optimizer-original-size").textContent = formatBytes(item.file.size);
    $("optimizer-optimized-size").textContent = item.optimizedSize ? formatBytes(item.optimizedSize) : "—";
    $("optimizer-reduction").textContent = item.optimizedSize ? `${((1 - item.optimizedSize / item.file.size) * 100).toFixed(1)}%` : "—";
    $("optimizer-dimensions").textContent = item.image ? `${item.image.naturalWidth} × ${item.image.naturalHeight}` : "—";
  }

  function syncOptimizerControls() {
    const lossless = $("optimizer-lossless").checked;
    const png = $("optimizer-format").value === "png";
    $("optimizer-format").disabled = lossless;
    $("optimizer-quality").disabled = lossless || png;
    $("optimizer-quality-value").textContent = lossless || png ? "100%" : `${$("optimizer-quality").value}%`;
    $("optimizer-process").disabled = !state.optimizer.files.length;
    $("optimizer-save-all").disabled = !state.optimizer.files.some((item) => item.optimizedBlob);
  }

  function invalidateOptimizerResults() {
    state.optimizer.files.forEach((item) => {
      item.optimizedBlob = null;
      item.optimizedImage = null;
      item.optimizedSize = 0;
      item.optimizedMime = "";
      item.optimizedExtension = "";
      if (item.optimizedUrl) URL.revokeObjectURL(item.optimizedUrl);
      item.optimizedUrl = "";
    });
    optimizerOptimizedCanvas.hidden = true;
    $("optimizer-empty-preview").hidden = false;
    renderOptimizerQueue();
    updateOptimizerStats();
  }

  async function showOptimizerFile(index) {
    if (index < 0 || index >= state.optimizer.files.length) return;
    state.optimizer.current = index;
    const item = optimizerCurrentFile();
    $("optimizer-current-name").textContent = item.name;
    $("optimizer-current-index").textContent = `${index + 1} / ${state.optimizer.files.length}`;
    optimizerOptimizedCanvas.hidden = true;
    $("optimizer-empty-preview").hidden = false;
    await refreshOptimizerPreview();
    renderOptimizerQueue();
    syncOptimizerControls();
  }

  async function optimizeAll() {
    if (!state.optimizer.files.length) return;
    $("optimizer-process").disabled = true;
    setOptimizerNotice(t("optimizer.processing", { current: 0, total: state.optimizer.files.length }));
    for (let index = 0; index < state.optimizer.files.length; index++) {
      state.optimizer.current = index;
      await refreshOptimizerPreview();
      setOptimizerNotice(t("optimizer.processing", { current: index + 1, total: state.optimizer.files.length }));
    }
    renderOptimizerQueue();
    syncOptimizerControls();
    setOptimizerNotice(t("optimizer.completed", { count: state.optimizer.files.length }));
  }

  function optimizerFileName(item) {
    const stem = item.name.replace(/\.[^.]+$/, "");
    return `${stem}_optimized${item.optimizedExtension || ".webp"}`;
  }

  async function saveOptimizerFile(item) {
    if (!item.optimizedBlob) {
      const index = state.optimizer.files.indexOf(item);
      state.optimizer.current = index;
      await refreshOptimizerPreview();
    }
    const name = optimizerFileName(item);
    if (writableFolder(state.optimizer.outputHandle) || writableFolder(state.optimizer.inputHandle)) {
      const directory = state.optimizer.outputHandle || await state.optimizer.inputHandle.getDirectoryHandle("optimized", { create: true });
      const handle = await directory.getFileHandle(name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(item.optimizedBlob);
      await writable.close();
    } else {
      const url = URL.createObjectURL(item.optimizedBlob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
  }
  async function saveOptimizerCollection() {
    const files = state.optimizer.files;
    if (writableFolder(state.optimizer.outputHandle) || writableFolder(state.optimizer.inputHandle) || files.length === 1) {
      for (const item of files) await saveOptimizerFile(item);
      return;
    }
    const archive = window.__censorStationArchive;
    if (!archive?.createZip) throw new Error("El empaquetador ZIP no está disponible.");
    const zip = await archive.createZip(files.map((item) => ({ name: optimizerFileName(item), blob: item.optimizedBlob })));
    downloadBlob(zip, "censor-station-optimized.zip");
  }

  $("optimizer-format").addEventListener("change", () => { invalidateOptimizerResults(); syncOptimizerControls(); refreshOptimizerPreview(); });
  $("optimizer-quality").addEventListener("input", () => { invalidateOptimizerResults(); syncOptimizerControls(); refreshOptimizerPreview(); });
  $("optimizer-lossless").addEventListener("change", () => { invalidateOptimizerResults(); syncOptimizerControls(); refreshOptimizerPreview(); });
  $("optimizer-choose-input").addEventListener("click", async () => {
    try {
      const handle = await pickFolder();
      await startFolderLoading(handle.name);
      const files = await readImageFolder(handle);
      state.optimizer.inputHandle = handle;
      state.optimizer.files.forEach((item) => { URL.revokeObjectURL(item.url); if (item.optimizedUrl) URL.revokeObjectURL(item.optimizedUrl); });
      state.optimizer.files = files.map(makeOptimizerFile);
      state.optimizer.current = -1;
      $("optimizer-input-name").textContent = state.optimizer.inputHandle.name;
      $("optimizer-choose-output").disabled = !state.optimizer.files.length || !writableFolder(state.optimizer.inputHandle);
      clearOptimizerNotice();
      renderOptimizerQueue();
      syncOptimizerControls();
      if (state.optimizer.files.length) await showOptimizerFile(0); else setOptimizerNotice(t("notice.noImages"), "error");
    } catch (error) { if (error.name !== "AbortError") setOptimizerNotice(error.message, "error"); }
    finally { $("folder-loading").close(); }
  });
  $("optimizer-choose-output").addEventListener("click", async () => { try { state.optimizer.outputHandle = await pickFolder(); $("optimizer-output-name").textContent = t("toolbar.outputName", { name: state.optimizer.outputHandle.name }); } catch (error) { if (error.name !== "AbortError") setOptimizerNotice(error.message, "error"); } });
  $("optimizer-process").addEventListener("click", () => optimizeAll());
  $("optimizer-save-all").addEventListener("click", async () => {
    if (!state.optimizer.files.length) return;
    try {
      if (state.optimizer.files.some((item) => !item.optimizedBlob)) await optimizeAll();
      await saveOptimizerCollection();
      setOptimizerNotice(state.optimizer.files.length === 1 ? t("optimizer.savedOne") : t("optimizer.savedMany", { count: state.optimizer.files.length }));
    } catch (error) { setOptimizerNotice(error.message, "error"); }
  });

  return { optimizerCurrentFile, renderOptimizerQueue, updateOptimizerStats,
  syncOptimizerControls };
}
