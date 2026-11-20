import { state } from "./modules/store.js";
import { clamp, polygonBounds, renderPolygon, tracePolygon } from "./modules/geometry.js";
import { advancedValue, drawAdvancedPixelate, drawSquareBar, pixelBlockSize } from "./modules/effects.js";
import { currentLanguage, setLanguage, t } from "./modules/i18n.js";
import { loadSettings, saveSettings } from "./modules/settings.js";

const CLASS_OPTIONS = [
  { value: "vagina", labelKey: "class.vagina", asset: "/assets/icons/genital_icons/pussy_icon.png", visible: true, enabled: true },
  { value: "penis", labelKey: "class.penis", asset: "/assets/icons/genital_icons/penis_icon.png", visible: true, enabled: true },
  { value: "anus", labelKey: "class.anus", asset: "/assets/icons/genital_icons/anus_icon.png", visible: true, enabled: true },
  { value: "nipple", labelKey: "class.nipple", visible: false, enabled: false },
  { value: "pubic hair", labelKey: "class.pubicHair", visible: false, enabled: false },
  { value: "female face", labelKey: "class.femaleFace", visible: false, enabled: false },
  { value: "male face", labelKey: "class.maleFace", visible: false, enabled: false },
];

const GIF_FRAME_CAP = 300;
const VIDEO_FRAME_RATE = 24;

function gifTools() { return window.__censorStationGif || null; }

function isGifFile(file) {
  return file?.type === "image/gif" || /\.gif$/i.test(file?.name || "");
}

function isVideoFile(file) {
  return file?.type === "video/mp4" || /\.mp4$/i.test(file?.name || "");
}

function videoFrameSchedule(duration, fps = VIDEO_FRAME_RATE) {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("El MP4 no tiene una duración válida.");
  const count = Math.ceil(duration * fps);
  if (count > GIF_FRAME_CAP) throw new Error(t("video.frameLimit", { count, limit: GIF_FRAME_CAP }));
  return Array.from({ length: count }, (_, index) => ({
    index,
    timestamp: index / fps,
    delay: Math.round(1000 / fps),
  }));
}

/** Every GIF frame enters the queue as a pending image; Analyze fills detections. */
function makeGifFrameFile({ gifId, gifName, frame, detections, mediaType = "gif" }) {
  return {
    file: null,
    name: `${gifName.replace(/\.[^.]+$/, "")} · f${frame.index + 1}`,
    url: frame.dataUrl,
    image: null,
    detections,
    analyzed: false,
    status: "",
    kind: "gif-frame",
    mediaType,
    gifId,
    gifName,
    frameIndex: frame.index,
    frameFile: frame.file || `frame-${String(frame.index).padStart(4, "0")}.png`,
    frameDelay: frame.delay,
  };
}

function gifRecordFor(item) {
  if (!item || item.kind !== "gif-frame") return null;
  return state.gifs.get(item.gifId) || null;
}

async function decodeGifFrames(file, dataUrl, { onExtractProgress } = {}) {
  // Prefer the streaming endpoint so the loading dialog counts frames live;
  // fall back to the single-shot endpoint (then the browser decoder) below.
  try {
    const streamed = await decodeGifFramesStream(dataUrl, onExtractProgress);
    if (streamed) return streamed;
  } catch (streamError) {
    console.warn("GIF streaming extract unavailable; using single-shot extract.", streamError);
  }
  try {
    const response = await fetch("/api/gif/extract", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dataUrl, maxFrames: GIF_FRAME_CAP }),
    });
    const result = await response.json();
    if (response.ok && result.ok) {
      return { source: "server", width: result.width, height: result.height, loop: result.loop, frameCount: result.frameCount, frames: result.frames };
    }
    throw new Error(result.message || "Desktop GIF decoder unavailable.");
  } catch (serverError) {
    const tools = gifTools();
    if (!tools) throw serverError;
    console.warn("Desktop GIF decoder unavailable; using the browser decoder.", serverError);
    return { source: "browser", ...(await tools.decodeGif(file, { maxFrames: GIF_FRAME_CAP })) };
  }
}

/** Read the SSE stream from /api/gif/extract-stream; null when unsupported. */
async function decodeGifFramesStream(dataUrl, onExtractProgress) {
  const response = await fetch("/api/gif/extract-stream", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ dataUrl, maxFrames: GIF_FRAME_CAP }),
  });
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      const chunk = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const line of chunk.split("\n")) {
        const text = line.startsWith("data:") ? line.slice(5).trim() : "";
        if (!text) continue;
        const event = JSON.parse(text);
        if (event.finished) {
          finished = event;
        } else if (Number.isFinite(event.done)) {
          onExtractProgress?.(event.done, event.total);
        }
      }
      boundary = buffer.indexOf("\n\n");
    }
  }
  if (!finished || finished.ok === false) {
    if (finished && finished.message) throw new Error(finished.message);
    return null;
  }
  return { source: "server", width: finished.width, height: finished.height, loop: finished.loop, frameCount: finished.frameCount, frames: finished.frames };
}

function waitForVideoEvent(video, eventName, readyState) {
  if (video.readyState >= readyState) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener(eventName, onReady);
      video.removeEventListener("error", onError);
    };
    const onReady = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error("El navegador no pudo decodificar el MP4.")); };
    video.addEventListener(eventName, onReady, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
}

async function seekVideoFrame(video, timestamp) {
  if (video.readyState >= 2 && Math.abs(video.currentTime - timestamp) < 0.001) return;
  await new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    const onSeeked = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error("No se pudo extraer un frame del MP4.")); };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.currentTime = timestamp;
  });
}

async function decodeMp4Frames(file, { onExtractProgress } = {}) {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  try {
    const metadataReady = waitForVideoEvent(video, "loadedmetadata", 1);
    video.src = objectUrl;
    video.load();
    await metadataReady;

    const schedule = videoFrameSchedule(video.duration);
    onExtractProgress?.(0, schedule.length);
    await waitForVideoEvent(video, "loadeddata", 2);

    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) throw new Error("El MP4 no contiene frames de video decodificables.");
    const canvasElement = document.createElement("canvas");
    canvasElement.width = width;
    canvasElement.height = height;
    const context = canvasElement.getContext("2d");
    const frames = [];

    for (const point of schedule) {
      if (point.timestamp > 0) await seekVideoFrame(video, point.timestamp);
      // Let the decoded frame settle before sampling it; drawing immediately
      // after `seeked` can capture an in-progress/low-quality frame.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      context.drawImage(video, 0, 0, width, height);
      const blob = await new Promise((resolve, reject) => {
        canvasElement.toBlob((result) => result ? resolve(result) : reject(new Error("No se pudo guardar un frame del MP4.")), "image/png");
      });
      frames.push({ index: point.index, delay: point.delay, width, height, dataUrl: await blobToDataUrl(blob) });
      onExtractProgress?.(point.index + 1, schedule.length);
    }

    return { source: "browser", mediaType: "video", width, height, loop: 0, frameCount: frames.length, frames };
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

const ADVANCED_STYLE_COPY = {
  es: { pixelate: "AJUSTES PIXELATE", blur: "AJUSTES BLUR", lines: "AJUSTES LÍNEAS", "glow-white": "AJUSTES WHITE GLOW", frequency: "Frecuencia", shape: "Forma", irregularity: "Bordes irregulares", square: "Cuadrado", circle: "Círculo", diamond: "Diamante", radius: "Radio", passes: "Pasadas", count: "Cantidad", thickness: "Grosor", angle: "Ángulo", haloSize: "Tamaño del halo", haloStrength: "Intensidad del halo" },
  en: { pixelate: "PIXELATE TUNING", blur: "BLUR TUNING", lines: "LINES TUNING", "glow-white": "WHITE GLOW TUNING", frequency: "Frequency", shape: "Shape", irregularity: "Irregular edges", square: "Square", circle: "Circle", diamond: "Diamond", radius: "Radius", passes: "Passes", count: "Count", thickness: "Thickness", angle: "Angle", haloSize: "Halo size", haloStrength: "Halo strength" },
  ja: { pixelate: "PIXELATE 設定", blur: "BLUR 設定", lines: "ライン設定", "glow-white": "白い光の設定", frequency: "頻度", shape: "形", irregularity: "不規則なエッジ", square: "四角", circle: "円", diamond: "ひし形", radius: "半径", passes: "回数", count: "本数", thickness: "太さ", angle: "角度", haloSize: "ハローの大きさ", haloStrength: "ハローの強さ" },
  zh: { pixelate: "像素化设置", blur: "模糊设置", lines: "线条设置", "glow-white": "白色光晕设置", frequency: "频率", shape: "形状", irregularity: "不规则边缘", square: "方形", circle: "圆形", diamond: "菱形", radius: "半径", passes: "层数", count: "数量", thickness: "粗细", angle: "角度", haloSize: "光晕大小", haloStrength: "光晕强度" },
};

function advancedCopy(key) { return (ADVANCED_STYLE_COPY[currentLanguage] || ADVANCED_STYLE_COPY.en)[key] || key; }

const $ = (id) => document.getElementById(id);
const canvas = $("preview");
const ctx = canvas.getContext("2d");
const optimizerOriginalCanvas = $("optimizer-original-preview");
const optimizerOptimizedCanvas = $("optimizer-optimized-preview");
const optimizerOriginalCtx = optimizerOriginalCanvas.getContext("2d");
const optimizerOptimizedCtx = optimizerOptimizedCanvas.getContext("2d");

function renderClassOptions() {
  const container = $("class-options");
  container.innerHTML = "";
  CLASS_OPTIONS.filter((option) => option.visible).forEach(({ value, labelKey, asset, enabled }) => {
    const label = t(labelKey);
    const wrapper = document.createElement("div");
    wrapper.className = "class-toggle";
    wrapper.innerHTML = `<button type="button" class="class-toggle-button ${enabled ? "is-on" : ""}" data-class-toggle data-class="${value}" role="switch" aria-checked="${enabled}" aria-label="${escapeHtml(label)}"><span class="class-toggle-icon" aria-hidden="true"><img src="${asset}" alt="" /></span><span class="class-toggle-copy"><strong>${escapeHtml(label)}</strong></span></button>`;
    container.appendChild(wrapper);
  });
  container.querySelectorAll("[data-class-toggle]").forEach((button) => button.addEventListener("click", () => {
    const enabled = button.getAttribute("aria-checked") !== "true";
    button.setAttribute("aria-checked", String(enabled));
    button.classList.toggle("is-on", enabled);
    const option = CLASS_OPTIONS.find((candidate) => candidate.value === button.dataset.class);
    if (option) option.enabled = enabled;
    persistSettings();
  }));
}

function setNotice(message, type = "") {
  const notice = $("notice");
  notice.textContent = message;
  notice.className = `notice ${type}`.trim();
}

function clearNotice() { $("notice").className = "notice hidden"; }

function updateSingleModeUi() {
  const single = state.singleMode;
  const item = currentFile();
  const analyzeLabel = $("detect-all").querySelector(".button-label");
  const analyzeButton = $("detect-all");
  const modeKnown = Boolean(state.inputHandle || state.singleMode);
  if (!modeKnown) {
    analyzeLabel.textContent = "-----";
    $("save-all").querySelector(".button-label").textContent = "-----";
    $("save-single").querySelector(".button-label").textContent = "-----";
    $("approve").querySelector(".button-label").textContent = "-----";
    $("approve-all").querySelector(".button-label").textContent = "-----";
  } else {
    const multi = state.files.length > 1;
    analyzeLabel.textContent = t(multi ? "toolbar.analyze" : "toolbar.analyzeImage");
    const isGifFrame = item?.kind === "gif-frame";
    $("save-all").querySelector(".button-label").textContent = t("toolbar.saveApproved");
    // In single-image mode the solo save button targets whatever is selected:
    // a still image saves as an image, a GIF frame reassembles the whole GIF.
    $("save-single").querySelector(".button-label").textContent = t(isGifFrame ? "toolbar.saveGif" : "toolbar.saveImage");
    const actionKey = item && state.current === state.files.length - 1 ? "actions.save" : "actions.approve";
    $("approve").querySelector(".button-label").textContent = t(actionKey);
    $("approve-all").querySelector(".button-label").textContent = t("actions.approveAll");
  }
  const multiFiles = state.files.length > 1;
  analyzeButton.title = t(multiFiles ? "toolbar.analyze" : "toolbar.analyzeImage");
  analyzeButton.disabled = !state.files.length || state.analysis.active;
  const detectSingleButton = $("detect-single");
  if (detectSingleButton) {
    detectSingleButton.querySelector(".button-label").textContent = t("toolbar.analyzeImage");
    detectSingleButton.title = t("toolbar.analyzeImage");
    // Show only when there is a choice to make: 2+ items in the queue
    // (folder mode, or a single GIF expanded into frames). With just one
    // image both buttons would target the same file, so keep only one.
    detectSingleButton.hidden = !multiFiles;
    detectSingleButton.disabled = !item || state.analysis.active;
  }
  const unloadModelButton = $("unload-model");
  if (unloadModelButton) unloadModelButton.disabled = state.analysis.active;
  const approveAllButton = $("approve-all");
  if (approveAllButton) {
    approveAllButton.title = t("actions.approveAll");
    // Needs at least one pending item; pointless with 0-1 files and while
    // the detector is running (statuses would be overwritten mid-flight).
    const pendingCount = state.files.filter((file) => file.status !== "approved" && file.status !== "rejected").length;
    approveAllButton.disabled = pendingCount === 0 || state.analysis.active;
  }
  $("reject").disabled = !item;
  $("approve").disabled = !item;
  $("save-all").hidden = single;
  $("save-single").hidden = !single;
  $("save-single").disabled = !single || !item;
  $("choose-output").disabled = single || !state.inputHandle || !writableFolder(state.inputHandle);
  if (single && item) {
    $("input-name").textContent = item.name;
    $("output-name").textContent = t("toolbar.singleHint");
  } else {
    $("input-name").textContent = state.inputHandle?.name || t("toolbar.noFolder");
    $("output-name").textContent = state.outputHandle ? t("toolbar.outputName", { name: state.outputHandle.name }) : t("toolbar.outputHint");
  }
}

function renderAnalysisProgress() {
  const progress = state.analysis;
  const panel = $("analysis-progress");
  const cancelButton = $("cancel-analysis");
  if (!progress.active) {
    panel.hidden = true;
    if (cancelButton) cancelButton.hidden = true;
    return;
  }
  const total = Math.max(1, progress.total);
  const progressUnits = Math.min(total, progress.completed + (progress.completed < total ? progress.stepFraction : 0));
  const percent = Math.round(Math.min(1, progressUnits / total) * 100);
  $("analysis-progress-label").textContent = t("progress.analyzing", { current: progress.current, total });
  $("analysis-progress-value").textContent = `${percent}%`;
  $("analysis-progress-bar").style.width = `${percent}%`;
  $("analysis-progress-track").setAttribute("aria-valuenow", String(percent));
  if (cancelButton) {
    cancelButton.hidden = false;
    cancelButton.disabled = progress.cancelRequested;
    cancelButton.textContent = t(progress.cancelRequested ? "analysis.cancelling" : "analysis.cancel");
    cancelButton.title = t("analysis.cancelTitle");
  }
  panel.hidden = false;
}

function requestAnalysisCancel() {
  if (!state.analysis.active || state.analysis.cancelRequested) return;
  state.analysis.cancelRequested = true;
  renderAnalysisProgress();
  setNotice(t("analysis.cancelPending"));
}

function startAnalysisProgress(total) {
  if (state.analysis.timer) clearInterval(state.analysis.timer);
  state.analysis = { active: true, cancelRequested: false, current: 1, completed: 0, total, stepFraction: 0, timer: null };
  startAnalysisStep(1, 0);
}

function ensureAnalysisCancelButton() {
  if ($("cancel-analysis")) return;
  const progressValue = $("analysis-progress-value");
  if (!progressValue) return;
  const button = document.createElement("button");
  button.type = "button";
  button.id = "cancel-analysis";
  button.className = "button ghost-danger analysis-cancel";
  button.dataset.i18n = "analysis.cancel";
  button.dataset.i18nTitle = "analysis.cancelTitle";
  button.hidden = true;
  button.textContent = t("analysis.cancel");
  progressValue.before(button);
}

ensureAnalysisCancelButton();
$("cancel-analysis").addEventListener("click", requestAnalysisCancel);

let analysisEtaMs = 0;

function startAnalysisStep(current, completed) {
  if (state.analysis.timer) clearInterval(state.analysis.timer);
  state.analysis.current = current;
  state.analysis.completed = completed;
  state.analysis.stepFraction = 0;
  state.analysis.stepStart = performance.now();
  state.analysis.timer = setInterval(() => {
    if (!state.analysis.active) return;
    if (analysisEtaMs > 0) {
      const elapsed = performance.now() - state.analysis.stepStart;
      state.analysis.stepFraction = Math.min(.95, .95 * (1 - Math.exp(-2 * elapsed / analysisEtaMs)));
    } else {
      const fraction = state.analysis.stepFraction;
      state.analysis.stepFraction = fraction < .45 ? Math.min(.45, fraction + .05) : Math.min(.9, fraction + .004);
    }
    renderAnalysisProgress();
  }, 120);
  renderAnalysisProgress();
}

function updateAnalysisProgress(current, completed) {
  if (state.analysis.stepStart) {
    const elapsed = Math.max(1, performance.now() - state.analysis.stepStart);
    analysisEtaMs = analysisEtaMs > 0 ? analysisEtaMs * .6 + elapsed * .4 : elapsed;
  }
  state.analysis.current = current;
  state.analysis.completed = completed;
  state.analysis.stepFraction = 0;
  if (completed >= state.analysis.total && state.analysis.timer) {
    clearInterval(state.analysis.timer);
    state.analysis.timer = null;
  }
  renderAnalysisProgress();
}

function finishAnalysisProgress() {
  if (state.analysis.timer) clearInterval(state.analysis.timer);
  state.analysis.timer = null;
  state.analysis.completed = state.analysis.total;
  state.analysis.active = false;
  renderAnalysisProgress();
}

function selectedClasses() {
  return [...document.querySelectorAll("[data-class-toggle][aria-checked=\"true\"]")].map((button) => button.dataset.class);
}

function applyLanguage() {
  renderGifTargetSize();
  document.documentElement.lang = currentLanguage;
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    if (element.id === "input-name" && (state.inputHandle || state.singleMode)) return;
    if (element.id === "output-name" && state.outputHandle) return;
    if (element.id === "current-name" && currentFile()) return;
    if (element.id === "optimizer-input-name" && state.optimizer.inputHandle) return;
    if (element.id === "optimizer-output-name" && state.optimizer.outputHandle) return;
    if (element.id === "optimizer-current-name" && optimizerCurrentFile()) return;
    element.textContent = t(element.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((element) => { element.title = t(element.dataset.i18nTitle); });
  document.querySelectorAll("[data-i18n-aria-label]").forEach((element) => { element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel)); });
  document.querySelectorAll("option[data-i18n]").forEach((element) => { element.textContent = t(element.dataset.i18n); });
  $("language-select").value = currentLanguage;
  renderClassOptions();
  updateSingleModeUi();
  renderAnalysisProgress();
  renderQueue();
  renderLayers();
  syncControls();
  draw();
  renderOptimizerQueue();
  syncOptimizerControls();
  updateOptimizerStats();
}

$("language-select").addEventListener("change", (event) => {
  setLanguage(event.target.value);
  applyLanguage();
});

document.querySelectorAll("[data-app-tab]").forEach((button) => button.addEventListener("click", () => {
  const tab = button.dataset.appTab;
  document.querySelectorAll("[data-app-tab]").forEach((item) => {
    const active = item === button;
    item.classList.toggle("is-active", active);
    item.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll("[data-app-panel]").forEach((panel) => { panel.hidden = panel.dataset.appPanel !== tab; });
  if (tab === "optimizer") {
    renderOptimizerQueue();
    syncOptimizerControls();
    updateOptimizerStats();
  }
}));

function fileStatus(file) {
  if (file.status === "approved") return t("status.approved");
  if (file.status === "rejected") return t("status.rejected");
  if (file.kind === "gif-frame") {
    const total = state.gifs.get(file.gifId)?.frameCount;
    const prefix = file.mediaType === "video" ? "MP4" : "GIF";
    const label = `${prefix} ${file.frameIndex + 1}${Number.isFinite(total) ? `/${total}` : ""}`;
    if (file.trackingLost) return `${label} · ${t("status.pending")}`;
    if (file.status === "edited") return `${label} · ${t("status.edited")}`;
    if (!file.analyzed) return `${label} · ${t("status.pending")}`;
    if (!file.detections.length) return `${label} · ${t("status.noLayers")}`;
    const base = file.detections.length === 1 ? t("status.detectedOne") : t("status.detectedMany", { count: file.detections.length });
    return `${label} · ${base}`;
  }
  if (file.status === "edited") return t("status.edited");
  if (file.detections.length === 1) return t("status.detectedOne");
  if (file.detections.length) return t("status.detectedMany", { count: file.detections.length });
  return file.analyzed ? t("status.noLayers") : t("status.pending");
}

const queueRows = new Map();

function createQueueRow(file) {
  const node = document.createElement("div");
  node.className = "queue-item";
  node.setAttribute("role", "button");
  node.tabIndex = 0;
  node._file = file;
  const thumb = document.createElement("img");
  thumb.className = "queue-thumb";
  thumb.alt = "";
  thumb.loading = "lazy";
  thumb.decoding = "async";
  thumb.src = file.url;
  const copy = document.createElement("div");
  const name = document.createElement("div");
  name.className = "queue-name";
  const status = document.createElement("div");
  status.className = "queue-status";
  copy.append(name, status);
  node.append(thumb, copy);
  node._name = name;
  node._status = status;
  const select = (event) => selectQueueItem(Number(node.dataset.index), event);
  node.addEventListener("click", select);
  node.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    select(event);
  });
  return node;
}

function updateQueueRow(node, file, index) {
  const active = index === state.current;
  const selected = state.queueSelection.has(index);
  const failed = Boolean(file.trackingLost);
  const statusClass = failed ? "failed" : (file.status || (file.analyzed ? "detected" : ""));
  const className = `queue-item${active ? " active" : ""}${selected ? " selected-for-analysis" : ""}${failed ? " tracking-failed" : ""}`;
  if (node.className !== className) node.className = className;
  if (node.dataset.index !== String(index)) node.dataset.index = String(index);
  const pressed = String(selected);
  if (node.getAttribute("aria-pressed") !== pressed) node.setAttribute("aria-pressed", pressed);
  if (node._name.textContent !== file.name) {
    node._name.textContent = file.name;
    node._name.title = file.name;
  }
  const statusText = fileStatus(file);
  if (node._status.textContent !== statusText) node._status.textContent = statusText;
  const statusClassName = `queue-status ${statusClass}`;
  if (node._status.className !== statusClassName) node._status.className = statusClassName;
}

function renderQueue() {
  const list = $("queue-list");
  $("queue-count").textContent = String(state.files.length);
  $("item-count").textContent = `ITEMS: ${state.files.length}`;
  if (!state.files.length) {
    queueRows.clear();
    list.className = "queue-list empty-state";
    list.textContent = t("queue.empty");
    return;
  }
  if (list.classList.contains("empty-state")) {
    list.textContent = "";
    list.className = "queue-list";
  }
  const present = new Set(state.files);
  [...list.children].forEach((child) => {
    if (!present.has(child._file)) {
      child.remove();
      if (child._file) queueRows.delete(child._file);
    }
  });
  let cursor = 0;
  for (const file of state.files) {
    let node = queueRows.get(file);
    if (!node) {
      node = createQueueRow(file);
      queueRows.set(file, node);
    }
    updateQueueRow(node, file, cursor);
    if (list.children[cursor] !== node) list.insertBefore(node, list.children[cursor] || null);
    cursor += 1;
  }
}

function selectQueueItem(index, event = {}) {
  if (state.analysis.active || !state.files[index]) return;
  if (event.ctrlKey || event.metaKey) {
    if (state.queueSelection.has(index)) state.queueSelection.delete(index);
    else state.queueSelection.add(index);
  } else {
    state.queueSelection.clear();
    state.queueSelection.add(index);
  }
  showFile(index);
}

function queueAnalysisTargets() {
  const selected = [...state.queueSelection]
    .filter((index) => state.files[index])
    .sort((first, second) => first - second);
  return selected.length > 1 ? selected : state.files.map((_, index) => index);
}

function removeLegacyQueueSelectionUi() {
  document.querySelectorAll(".queue-selection-help, .queue-selection-controls, .recheck-section").forEach((element) => element.remove());
}

function escapeHtml(value) { return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char])); }

function layerName(box, index) {
  return `${t("layers.layer")} ${index + 1}`;
}

function detectedPartName(box) {
  const className = String(box.class || "").trim();
  if (!className) return "";
  const key = `class.${className}`;
  const translated = t(key);
  return translated === key ? className.replace(/\b\w/g, (character) => character.toUpperCase()) : translated;
}

function layerVisibilityIcon(hidden) {
  return `<svg class="layer-eye-icon ${hidden ? "is-hidden" : "is-visible"}" viewBox="0 0 32 24" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M10 4h12v2h4v2h3v3h2v2h-2v3h-3v2h-4v2H10v-2H6v-2H3v-3H1v-2h2V8h3V6h4zm1 3v2H7v2H5v2h2v2h4v2h10v-2h4v-2h2v-2h-2V9h-4V7z"/><path fill="currentColor" d="M13 8h6v2h2v4h-2v2h-6v-2h-2v-4h2z"/><path fill="#ffe7fc" d="M13 9h2v2h-2z"/>${hidden ? '<path fill="#100719" stroke="currentColor" stroke-width="2" d="M3 2h3v3h3v3h3v3h3v3h3v3h3v3h6v2h-9v-3h-3v-3h-3v-3H9v-3H6V7H3z"/>' : ""}</svg>`;
}

function layerThumbnailSignature(box, index) {
  return [index, box.mode, box.visible, box.padding, box.maskInset, box.manualBlank, box.brushEdits?.length || 0, box.polygon?.length || 0].join("|");
}

function paintLayerThumbnail(target, image, box) {
  const size = 84;
  const imageWidth = image.naturalWidth || image.width;
  const imageHeight = image.naturalHeight || image.height;
  const bounds = polygonBounds(box.polygon) || { x: 0, y: 0, w: imageWidth, h: imageHeight };
  // A blank manual layer used to crop the whole image just to paint an empty
  // 84px thumbnail; cap only that case so real layer previews keep context.
  const blank = Boolean(box.manualBlank) && !box.polygon?.length && !(box.brushEdits?.length);
  const side = Math.max(1, Math.round(blank
    ? Math.min(imageWidth, imageHeight, 192)
    : Math.min(imageWidth, imageHeight, Math.max(bounds.w, bounds.h) * 1.35)));
  const centerX = bounds.x + bounds.w / 2;
  const centerY = bounds.y + bounds.h / 2;
  const cropX = clamp(centerX - side / 2, 0, Math.max(0, imageWidth - side));
  const cropY = clamp(centerY - side / 2, 0, Math.max(0, imageHeight - side));
  const crop = document.createElement("canvas");
  crop.width = side;
  crop.height = side;
  Object.defineProperties(crop, { naturalWidth: { value: side }, naturalHeight: { value: side } });
  crop.getContext("2d").drawImage(image, cropX, cropY, side, side, 0, 0, side, side);
  const translatePoint = ([x, y]) => [x - cropX, y - cropY];
  const localBox = {
    ...box,
    polygon: (box.polygon || []).map(translatePoint),
    brushEdits: (box.brushEdits || []).map((edit) => ({ ...edit, x: edit.x - cropX, y: edit.y - cropY })),
  };
  const context = target.getContext("2d");
  context.clearRect(0, 0, size, size);
  context.imageSmoothingEnabled = true;
  context.drawImage(crop, 0, 0, size, size);
  if (box.visible !== false) context.drawImage(createCensoredLayer(crop, localBox, size, size), 0, 0);
}

function renderLayerThumbnails(item) {
  if (!item?.image) return;
  document.querySelectorAll("[data-layer-thumb]").forEach((target) => {
    const index = Number(target.dataset.layerThumb);
    const box = item.detections[index];
    if (!box) return;
    const signature = layerThumbnailSignature(box, index);
    if (target.dataset.signature === signature) return;
    paintLayerThumbnail(target, item.image, box);
    target.dataset.signature = signature;
  });
}

// The first thumbnail for a large image pays a one-off canvas/GPU setup cost.
// Warm it while the image is idle so the first pointer-down does not stall.
function warmLayerThumbnail(item) {
  if (!item?.image || item.thumbnailWarm) return;
  const pixels = (item.image.naturalWidth || 0) * (item.image.naturalHeight || 0);
  if (pixels <= 500000) {
    item.thumbnailWarm = true;
    return;
  }
  item.thumbnailWarm = true;
  const target = document.createElement("canvas");
  target.width = 84;
  target.height = 84;
  paintLayerThumbnail(target, item.image, {
    mode: state.defaultMode || "pixelate",
    padding: 0,
    polygon: [],
    brushEdits: [],
    manualBlank: true,
    visible: true,
  });
}

function scheduleLayerThumbnailWarmup(item) {
  if (!item?.image || item.thumbnailWarm) return;
  const run = () => {
    if (currentFile() !== item || item.thumbnailWarm) return;
    warmLayerThumbnail(item);
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 500 });
  else setTimeout(run, 80);
}

const layerRows = new WeakMap();

function createLayerRow() {
  const node = document.createElement("div");
  node.className = "layer-row";
  node.innerHTML = `
    <button type="button" class="layer-select" data-layer-select="0" aria-pressed="false">
      <canvas class="layer-mini-thumb" width="84" height="84" data-layer-thumb="0" aria-hidden="true"></canvas>
      <span class="layer-copy"><strong></strong><small></small><em class="layer-part"></em></span>
    </button>
    <button type="button" class="layer-visibility" data-layer-visibility="0"></button>`;
  node._select = node.querySelector("[data-layer-select]");
  node._thumb = node.querySelector("[data-layer-thumb]");
  node._name = node.querySelector(".layer-copy strong");
  node._kind = node.querySelector(".layer-copy small");
  node._part = node.querySelector(".layer-part");
  node._visibility = node.querySelector("[data-layer-visibility]");
  node._select.addEventListener("click", () => {
    state.selected = Number(node._select.dataset.layerSelect);
    state.brush = null;
    renderLayers();
    syncControls();
    draw();
  });
  node._visibility.addEventListener("click", (event) => {
    event.stopPropagation();
    const box = currentFile()?.detections[Number(node._visibility.dataset.layerVisibility)];
    if (!box) return;
    box.visible = box.visible === false;
    renderLayers();
    draw();
  });
  return node;
}

function updateLayerRow(node, box, index) {
  const selected = index === state.selected;
  const hidden = box.visible === false;
  const mode = ["pixelate", "blur", "lines", "black", "glow-white", "white"].includes(box.mode) ? box.mode : "pixelate";
  node._select.dataset.layerSelect = String(index);
  node._select.classList.toggle("active", selected);
  node._select.setAttribute("aria-pressed", String(selected));
  node._select.setAttribute("aria-label", layerName(box, index));
  node._thumb.dataset.layerThumb = String(index);
  node._thumb.className = `layer-mini-thumb mode-${mode}`;
  node._name.textContent = layerName(box, index);
  node._kind.textContent = t(box.source === "manual" ? "layers.manual" : "layers.auto");
  node._part.textContent = box.source === "manual" ? "" : detectedPartName(box);
  node._part.hidden = box.source === "manual";
  node._visibility.dataset.layerVisibility = String(index);
  node._visibility.classList.toggle("off", hidden);
  const action = t(hidden ? "layers.show" : "layers.hide");
  node._visibility.title = action;
  node._visibility.setAttribute("aria-label", action);
  node._visibility.setAttribute("aria-pressed", String(!hidden));
  if (node._visibility.dataset.hidden !== String(hidden)) {
    node._visibility.innerHTML = layerVisibilityIcon(hidden);
    node._visibility.dataset.hidden = String(hidden);
  }
}

function renderLayers() {
  const list = $("layer-list");
  const item = currentFile();
  if (!item?.detections.length) {
    list.className = "layer-list empty-state";
    list.textContent = item?.analyzed ? t("layers.noDetections") : t("layers.empty");
    return;
  }
  if (list.classList.contains("empty-state")) list.textContent = "";
  list.className = "layer-list";
  const fragment = document.createDocumentFragment();
  item.detections.forEach((box, index) => {
    let node = layerRows.get(box);
    if (!node) {
      node = createLayerRow();
      layerRows.set(box, node);
    }
    updateLayerRow(node, box, index);
    fragment.append(node);
  });
  list.replaceChildren(fragment);
  renderLayerThumbnails(item);
}

async function folderRequest(payload) {
  const response = await fetch("/api/folder", {
    method: "POST",
    headers: { "content-type": "application/json", "x-censor-station": "folder-access" },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.message || "No se pudo acceder a la carpeta local.");
  return result;
}

function fileListFolder(input, { includeVideo = false } = {}) {
  return new Promise((resolve, reject) => {
    input.value = "";
    input.onchange = () => {
      const files = [...(input.files || [])].filter((file) => mimeFromName(file.name) && (includeVideo || !isVideoFile(file)));
      input.onchange = null;
      if (!files.length) {
        reject(new DOMException("Cancelled", "AbortError"));
        return;
      }
      const firstPath = files[0].webkitRelativePath || files[0].name;
      const name = firstPath.split("/")[0] || "Selected folder";
      resolve({
        name,
        canWrite: false,
        async *values() {
          for (const file of files) yield { kind: "file", name: file.name, async getFile() { return file; } };
        },
      });
    };
    input.click();
  });
}

function localFolderHandle(id, name, subfolder = "") {
  return {
    name,
    canWrite: true,
    async *values() {
      const result = await folderRequest({ action: "list", id });
      for (const filename of result.files) {
        yield {
          kind: "file", name: filename,
          async getFile() {
            const result = await folderRequest({ action: "read", id, name: filename });
            const bytes = Uint8Array.from(atob(result.data), char => char.charCodeAt(0));
            return new File([bytes], filename, { type: mimeFromName(filename) });
          },
        };
      }
    },
    async getDirectoryHandle(child) { return localFolderHandle(id, child, child); },
    async getFileHandle(filename) {
      return {
        async createWritable() {
          let blob;
          return {
            async write(value) { blob = value; },
            async close() {
              await folderRequest({ action: "write", id, subfolder, name: filename, dataUrl: await blobToDataUrl(blob) });
            },
          };
        },
      };
    },
  };
}

async function pickFolder({ includeVideo = false } = {}) {
  if (window.showDirectoryPicker) return window.showDirectoryPicker({ mode: "readwrite" });
  try {
    const result = await folderRequest({ action: "pick" });
    if (result.cancelled) throw new DOMException("Cancelled", "AbortError");
    return localFolderHandle(result.id, result.name);
  } catch (error) {
    if (error.name === "AbortError") throw error;
    return fileListFolder($("folder-input"), { includeVideo });
  }
}

function writableFolder(handle) { return Boolean(handle && handle.canWrite !== false); }

const folderLoadingText = {
  es: ["Cargando carpeta…", "imágenes cargadas"],
  en: ["Loading folder…", "images loaded"],
  ja: ["フォルダーを読み込み中…", "枚読み込み済み"],
  zh: ["正在加载文件夹…", "张图片已加载"],
};
function updateFolderLoading(count) {
  $("folder-loading-count").textContent = count + " " + (folderLoadingText[currentLanguage] || folderLoadingText.en)[1];
}
async function startFolderLoading(name, { title } = {}) {
  $("folder-loading-title").textContent = title || (folderLoadingText[currentLanguage] || folderLoadingText.en)[0];
  $("folder-loading-name").textContent = name;
  updateFolderLoading(0);
  if (!$("folder-loading").open) $("folder-loading").showModal();
  await new Promise(resolve => setTimeout(resolve, 20));
}
function updateGifLoading(count, total) {
  const suffix = Number.isFinite(total) && total > 0 ? ` / ${total}` : "";
  $("folder-loading-count").textContent = count + suffix + " " + t("gif.framesLoaded");
}
$("folder-loading").addEventListener("cancel", event => event.preventDefault());

/** Keep the loading dialog informative while a GIF expands frame by frame. */
async function withGifExpandingNotice(name, expand, title = t("gif.expanding")) {
  await startFolderLoading(name, { title });
  // startFolderLoading leaves "0 images loaded" on the counter; replace it
  // immediately so the wait shows frames, not images. The total is unknown
  // until the decoder responds, so the count fills in as frames arrive.
  updateGifLoading(0);
  try {
    return await expand(updateGifLoading);
  } finally {
    $("folder-loading").close();
  }
}

function makeFile(file) {
  return { file, name: file.name, url: URL.createObjectURL(file), image: null, detections: [], analyzed: false, status: "" };
}

/** Expand every GIF in the intake into its full-canvas frames before analysis.
 *  Frames enter the queue immediately as pending items; detection happens
 *  later via the Analyze button (same as still images). */
async function expandGifIntake(files, { onFrameCount, onFrameTotal } = {}) {
  const expanded = [];
  for (const file of files) {
    const mediaType = isVideoFile(file) ? "video" : "gif";
    if (!isGifFile(file) && mediaType !== "video") {
      expanded.push({ file, name: file.name, url: URL.createObjectURL(file), image: null, detections: [], analyzed: false, status: "" });
      continue;
    }
    try {
      const onExtractProgress = (done, total) => {
        // Live extraction progress: the total is known before every frame is queued.
        onFrameTotal?.(total);
        updateGifLoading(done, total);
      };
      const decoded = mediaType === "video"
        ? await decodeMp4Frames(file, { onExtractProgress })
        : await decodeGifFrames(file, await blobToDataUrl(file), { onExtractProgress });
      onFrameTotal?.(decoded.frameCount);
      const gifId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const record = {
        id: gifId,
        name: file.name,
        mediaType,
        source: decoded.source,
        width: decoded.width,
        height: decoded.height,
        loop: decoded.loop,
        frameCount: decoded.frameCount,
        analyzed: false,
        frames: decoded.frames.map((frame, position) => ({
          index: frame.index ?? position,
          delay: frame.delay ?? 100,
          file: frame.file || `frame-${String(frame.index ?? position).padStart(4, "0")}.png`,
          dataUrl: frame.dataUrl,
        })),
      };
      state.gifs.set(gifId, record);
      for (const meta of record.frames) {
        expanded.push(makeGifFrameFile({ gifId, gifName: file.name, frame: meta, detections: [], mediaType }));
        onFrameCount?.(expanded.length);
      }
    } catch (error) {
      const limit = mediaType === "gif" ? parseGifLimit(error, file) : null;
      if (limit) {
        showGifLimitDialog({ name: file.name, count: limit.count, limit: limit.limit });
        setNotice(t("notice.gifTooManyFrames", { name: file.name, count: limit.count, limit: limit.limit }), "error");
      } else {
        setNotice(`No se pudo expandir ${file.name}: ${error.message}`, "error");
      }
    }
  }
  return expanded;
}

function dataUrlToImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("No se pudo leer un frame del GIF."));
    image.src = dataUrl;
  });
}

/** Detect the "<count> frames … <limit>" shape from either decoder. */
function parseGifLimit(error, file) {
  const match = /(\d+)\s*frames?;?\s*el m[áa]ximo es\s*(\d+)|(\d+)\s*frames?.*?(\d+)/i.exec(error?.message || "");
  if (!match) return null;
  const count = Number(match[1] || match[3]);
  const limit = Number(match[2] || match[4]);
  if (!Number.isFinite(count) || !Number.isFinite(limit)) return null;
  void file;
  return { count, limit };
}

function showGifLimitDialog({ name, count, limit }) {
  const dialog = $("gif-limit-dialog");
  if (!dialog) return;
  $("gif-limit-title").textContent = t("dialog.gifLimitTitle");
  $("gif-limit-body").textContent = t("dialog.gifLimitBody", { name, count, limit });
  $("gif-limit-dismiss").textContent = t("dialog.dismiss");
  if (typeof dialog.showModal === "function" && !dialog.open) dialog.showModal();
}

async function loadImage(item) {
  if (item.image) return item.image;
  const image = new Image();
  image.src = item.url;
  await image.decode();
  item.image = image;
  return image;
}

function currentFile() { return state.files[state.current]; }

async function showFile(index) {
  if (index < 0 || index >= state.files.length) return;
  if (state.playback.active) stopPlayback({ restore: false });
  else state.playback.token += 1;
  state.current = index;
  const item = currentFile();
  state.selected = item.detections.length ? 0 : -1;
  renderQueue();
  renderLayers();
  $("current-name").textContent = item.name;
  $("current-index").textContent = `${index + 1} / ${state.files.length}`;
  $("previous").disabled = index === 0;
  $("next").disabled = index === state.files.length - 1;
  $("reject").disabled = false;
  $("approve").disabled = false;
  $("canvas-wrap").classList.remove("empty-canvas");
  canvas.hidden = false;
  await loadImage(item);
  fitCanvas(item);
  draw();
  syncControls();
  updateSingleModeUi();
  scheduleLayerThumbnailWarmup(item);
}

function fitCanvas(item) {
  const area = $("canvas-wrap");
  const ratio = Math.min((area.clientWidth - 24) / item.image.naturalWidth, (area.clientHeight - 24) / item.image.naturalHeight, 1);
  canvas.width = Math.max(1, Math.round(item.image.naturalWidth * ratio));
  canvas.height = Math.max(1, Math.round(item.image.naturalHeight * ratio));
  canvas.dataset.scale = String(ratio);
}

function ensureLayerList(item) {
  const list = $("layer-list");
  const expected = item?.detections?.length || 0;
  if (!list || !expected) return;
  const actual = list.querySelectorAll(".layer-row").length;
  if (list.classList.contains("empty-state") || actual !== expected) renderLayers();
}

function draw() {
  const item = currentFile();
  if (!item?.image) return;
  paintFrame(item);
  // Keep the layer stack recoverable if the component shell re-renders it.
  // While brushing, defer thumbnail work so the canvas updates without a stall.
  if (!state.brush) {
    ensureLayerList(item);
    renderLayerThumbnails(item);
  }
  $("detection-summary").textContent = item.detections.length === 1
    ? t("canvas.summaryOne", { status: item.status || t("status.pending") })
    : item.detections.length
      ? t("canvas.summaryMany", { count: item.detections.length, status: item.status || t("status.pending") })
      : t("canvas.manualHint");
}

const pendingRender = { canvas: false, layers: false, queue: false, controls: false, frame: 0 };

function requestRender(flags = {}) {
  if (flags.canvas) pendingRender.canvas = true;
  if (flags.layers) pendingRender.layers = true;
  if (flags.queue) pendingRender.queue = true;
  if (flags.controls) pendingRender.controls = true;
  if (pendingRender.frame) return;
  pendingRender.frame = requestAnimationFrame(flushRender);
}

function flushRender() {
  if (pendingRender.frame) {
    cancelAnimationFrame(pendingRender.frame);
    pendingRender.frame = 0;
  }
  const work = { ...pendingRender };
  pendingRender.canvas = false;
  pendingRender.layers = false;
  pendingRender.queue = false;
  pendingRender.controls = false;
  const item = currentFile();
  if (work.canvas && item?.image) paintFrame(item);
  if (work.layers) renderLayers();
  if (work.queue) renderQueue();
  if (work.controls) syncControls();
}

function paintFrame(item) {
  if (!item?.image) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(item.image, 0, 0, canvas.width, canvas.height);
  item.detections.forEach((box) => { if (box.visible !== false) drawDetection(box, item); });
}

function drawDetection(box, item = currentFile()) {
  const effect = createCensoredLayer(item.image, box, canvas.width, canvas.height);
  ctx.globalAlpha = 1;
  ctx.drawImage(effect, 0, 0);
  ctx.globalAlpha = 1;
}

function playbackFrames(item = currentFile()) {
  if (!item || item.kind !== "gif-frame") return [];
  return state.files
    .filter((file) => file.kind === "gif-frame" && file.gifId === item.gifId)
    .sort((first, second) => first.frameIndex - second.frameIndex);
}

function updatePlayButton() {
  const button = $("play-preview");
  if (!button) return;
  const active = state.playback.active;
  button.classList.toggle("playing", active);
  $("play-preview-icon").textContent = active ? "■" : "▶";
  const label = $("play-preview-label");
  if (label) {
    const key = active ? "play.stop" : "play.play";
    label.dataset.i18n = key;
    label.textContent = t(key);
  }
  button.title = t("play.title");
  button.setAttribute("aria-label", t("play.title"));
}

function refreshPlayAvailability() {
  const button = $("play-preview");
  if (!button) return;
  const frames = playbackFrames();
  button.disabled = !state.playback.active && (frames.length < 2 || state.tracking.active || state.analysis.active);
  updatePlayButton();
}

function stopPlayback({ restore = true } = {}) {
  if (!state.playback.active) return;
  state.playback.token += 1;
  state.playback.active = false;
  clearTimeout(state.playback.timer);
  state.playback.timer = 0;
  const frames = state.playback.frames;
  const savedIndex = state.playback.savedIndex;
  const savedSelected = state.playback.savedSelected;
  state.playback.frames = [];
  state.playback.savedIndex = -1;
  state.playback.savedSelected = -1;
  $("canvas-wrap").classList.remove("playing");
  updatePlayButton();
  refreshPlayAvailability();
  if (restore && savedIndex >= 0 && state.files[savedIndex]) {
    showFile(savedIndex).then(() => {
      if (savedSelected >= 0 && currentFile()?.detections[savedSelected]) {
        state.selected = savedSelected;
        renderLayers();
        draw();
        syncControls();
      }
    });
  } else if (frames[0]?.image) {
    draw();
  }
}

async function togglePlayback() {
  if (state.playback.active) {
    stopPlayback();
    return;
  }
  if (state.tracking.active || state.analysis.active) return;
  const frames = playbackFrames();
  if (frames.length < 2) return;
  const savedIndex = state.current;
  const savedSelected = state.selected;
  const token = ++state.playback.token;
  try {
    await Promise.all(frames.map(loadImage));
  } catch (error) {
    setNotice(t("play.loadError", { message: error.message || String(error) }), "error");
    return;
  }
  if (token !== state.playback.token || state.playback.active) return;
  state.playback.active = true;
  state.playback.frames = frames;
  state.playback.index = 0;
  state.playback.savedIndex = savedIndex;
  state.playback.savedSelected = savedSelected;
  fitCanvas(frames[0]);
  $("canvas-wrap").classList.add("playing");
  $("add-box").disabled = true;
  $("delete-box").disabled = true;
  $("tracking-run").disabled = true;
  updatePlayButton();
  refreshPlayAvailability();

  const step = () => {
    if (!state.playback.active) return;
    const frame = state.playback.frames[state.playback.index];
    paintFrame(frame);
    $("current-name").textContent = frame.name;
    $("current-index").textContent = `${frame.frameIndex + 1} / ${state.playback.frames.length}`;
    const rawDelay = Number(frame.frameDelay);
    const delay = Number.isFinite(rawDelay) && rawDelay > 0 ? Math.max(20, Math.min(1000, rawDelay)) : 100;
    state.playback.timer = setTimeout(() => {
      if (!state.playback.active) return;
      state.playback.index = (state.playback.index + 1) % state.playback.frames.length;
      step();
    }, delay);
  };
  step();
}

function snapLayerToDetections(layer, target, threshold) {
  return window.__censorStationTracking?.snapLayerToDetections?.(layer, target, threshold) || null;
}

function paintBounds(box) {
  const base = polygonBounds(box.polygon);
  let x1 = base ? base.x : Infinity, y1 = base ? base.y : Infinity;
  let x2 = base ? base.x + base.w : -Infinity, y2 = base ? base.y + base.h : -Infinity;
  for (const edit of box.brushEdits || []) {
    if (edit.mode === "erase") continue;
    const radius = edit.radius || 0;
    x1 = Math.min(x1, edit.x - radius); y1 = Math.min(y1, edit.y - radius);
    x2 = Math.max(x2, edit.x + radius); y2 = Math.max(y2, edit.y + radius);
  }
  if (!Number.isFinite(x1)) return null;
  return { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
}

function createEffectLayer(image, box, width, height) {
  const effect = document.createElement("canvas");
  effect.width = width;
  effect.height = height;
  const effectCtx = effect.getContext("2d");
  const scaleX = width / Math.max(1, image.naturalWidth);
  const scaleY = height / Math.max(1, image.naturalHeight);
  const bounds = paintBounds(box);
  if ((box.mode === "lines" || box.mode === "black") && !bounds) return effect;
  const safe = bounds || { x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight };
  const boxY = safe.y * scaleY;
  const boxH = safe.h * scaleY;

  if (box.mode === "lines" || box.mode === "black") {
    effectCtx.globalAlpha = 1;
    effectCtx.fillStyle = "#000000";
    const lineCount = box.mode === "lines" ? advancedValue(box, "lineCount", 6) : 1;
    const thickness = Math.max(2, boxH * (box.mode === "lines" ? advancedValue(box, "lineThickness", 8) / 100 : .14));
    const angle = (box.mode === "lines" ? advancedValue(box, "lineAngle", -10) : -10) * Math.PI / 180;
    const paintBar = (y) => {
      const halfLength = width / 2 + thickness;
      drawSquareBar(effectCtx, width / 2 - Math.cos(angle) * halfLength, y - Math.sin(angle) * halfLength, width / 2 + Math.cos(angle) * halfLength, y + Math.sin(angle) * halfLength, thickness);
    };
    if (lineCount === 1) {
      paintBar(boxY + boxH * .5);
      return effect;
    }
    // Tile the same rhythm beyond the painted bounds so brush additions reveal lines too.
    const pad = Number(box.padding || 0);
    const topY = safe.y - pad, bottomY = safe.y + safe.h + pad;
    const spacing = boxH * .76 / (lineCount - 1);
    const firstY = boxY + boxH * .12;
    // Untouched layers keep the exact legacy bars; only edited/extended masks tile further.
    const extended = pad > 0 || (box.brushEdits || []).some((edit) => edit.mode !== "erase");
    const firstIndex = extended ? Math.ceil((topY * scaleY - firstY) / spacing) : 0;
    const lastIndex = extended ? Math.floor((bottomY * scaleY - firstY) / spacing) : lineCount - 1;
    for (let index = firstIndex; index <= lastIndex; index++) paintBar(firstY + spacing * index);
    return effect;
  }

  if (box.mode === "white") {
    effectCtx.fillStyle = "#f3f4f5";
    effectCtx.fillRect(0, 0, width, height);
    return effect;
  }

  const renderScale = (scaleX + scaleY) / 2;
  const block = box.mode === "pixelate" ? pixelBlockSize(box, renderScale) : 1;
  const source = document.createElement("canvas");
  source.width = Math.max(1, Math.round(width / block));
  source.height = Math.max(1, Math.round(height / block));
  source.getContext("2d").drawImage(image, 0, 0, image.naturalWidth, image.naturalHeight, 0, 0, source.width, source.height);
  if (box.mode === "pixelate") drawAdvancedPixelate(effectCtx, source, width, height, block, box);
  else {
    if (box.mode === "blur") {
      const radius = advancedValue(box, "blurRadius", 10) * advancedValue(box, "blurPasses", 1) * renderScale;
      effectCtx.filter = `blur(${Math.max(1, radius)}px)`;
    }
    effectCtx.imageSmoothingEnabled = true;
    effectCtx.drawImage(source, 0, 0, source.width, source.height, 0, 0, width, height);
  }
  effectCtx.filter = "none";
  return effect;
}

function createMaskCanvas(box, width, height, scale, offsetX = 0, offsetY = 0) {
  const mask = document.createElement("canvas");
  mask.width = Math.max(1, Math.round(width));
  mask.height = Math.max(1, Math.round(height));
  const maskCtx = mask.getContext("2d");
  const local = (pointX, pointY) => [pointX * scale - offsetX, pointY * scale - offsetY];
  const polygon = renderPolygon(box).map(([pointX, pointY]) => local(pointX, pointY));
  const paintMaskShape = (target) => {
    if (polygon.length < 3) return;
    target.fillStyle = "#fff";
    tracePolygon(target, polygon);
    const inset = Number(box.padding || 0) * scale;
    if (inset > 0) {
      target.lineJoin = "round";
      target.lineWidth = inset * 2;
      target.stroke();
    }
    target.fill();
  };
  if (!box.manualBlank) {
    paintMaskShape(maskCtx);
  }

  for (const edit of box.brushEdits || []) {
    const [pointX, pointY] = local(edit.x, edit.y);
    maskCtx.globalCompositeOperation = edit.mode === "erase" ? "destination-out" : "source-over";
    maskCtx.fillStyle = edit.mode === "erase" ? "#000" : "#fff";
    maskCtx.beginPath();
    maskCtx.arc(pointX, pointY, Math.max(1, edit.radius * scale), 0, Math.PI * 2);
    maskCtx.fill();
  }
  maskCtx.globalCompositeOperation = "source-over";
  return mask;
}

canvas.addEventListener("contextmenu", (event) => event.preventDefault());

function createManualLayer(item) {
  item.detections.push(inheritGlobalSettings({ mode: state.defaultMode || "pixelate", padding: 0, source: "manual", class: "MANUAL", polygon: [], brushEdits: [], visible: true, manualBlank: true }));
  if (item.status !== "approved" && item.status !== "rejected") item.status = "edited";
  state.selected = item.detections.length - 1;
}

canvas.addEventListener("pointerdown", (event) => {
  const item = currentFile();
  if (!item?.image) return;
  if (event.button !== 0 && event.button !== 2) return;
  const created = item.detections.length === 0;
  if (created) {
    createManualLayer(item);
  }
  if (state.selected < 0 || !item.detections[state.selected]) state.selected = item.detections.length - 1;
  const rect = canvas.getBoundingClientRect();
  const scale = Number(canvas.dataset.scale || 1);
  state.brush = { mode: event.button === 2 ? "erase" : "add", boxIndex: state.selected, last: null, pointerId: event.pointerId };
  canvas.setPointerCapture(event.pointerId);
  event.preventDefault();
  brushAt((event.clientX - rect.left) / scale, (event.clientY - rect.top) / scale);
  syncControls();
  // Let the censorship paint before rebuilding the layer row and its thumbnail.
  if (created) requestRender({ layers: true, queue: true, controls: true });
});

canvas.addEventListener("pointermove", (event) => {
  if (state.brush && event.pointerId === state.brush.pointerId) {
    const rect = canvas.getBoundingClientRect();
    const scale = Number(canvas.dataset.scale || 1);
    brushLine((event.clientX - rect.left) / scale, (event.clientY - rect.top) / scale);
    event.preventDefault();
    return;
  }
});

canvas.addEventListener("pointerup", () => {
  state.brush = null;
  flushRender();
  const item = currentFile();
  if (!item?.image) return;
  ensureLayerList(item);
  renderLayerThumbnails(item);
});
canvas.addEventListener("pointercancel", () => {
  state.brush = null;
  flushRender();
  const item = currentFile();
  if (!item?.image) return;
  ensureLayerList(item);
  renderLayerThumbnails(item);
});
function brushRadius() { return Math.max(2, Number($("brush-size").value || 24)) / Number(canvas.dataset.scale || 1); }
function brushAt(x, y) { brushLine(x, y, true); flushRender(); }
function brushLine(x, y, first = false) {
  if (!state.brush) return;
  const item = currentFile();
  const box = item?.detections[state.brush.boxIndex];
  if (!box) return;
  delete item.trackingLost;
  if (!box.brushEdits) box.brushEdits = [];
  const maxX = item.image.naturalWidth, maxY = item.image.naturalHeight;
  const point = { x: clamp(x, 0, maxX), y: clamp(y, 0, maxY) };
  const radius = brushRadius();
  const previous = state.brush.last;
  const distance = previous && !first ? Math.hypot(point.x - previous.x, point.y - previous.y) : 0;
  const steps = Math.max(1, Math.ceil(distance / Math.max(1, radius * .35)));
  for (let index = 1; index <= steps; index++) {
    const amount = previous && !first ? index / steps : 1;
    box.brushEdits.push({ mode: state.brush.mode, x: previous && !first ? previous.x + (point.x - previous.x) * amount : point.x, y: previous && !first ? previous.y + (point.y - previous.y) * amount : point.y, radius });
  }
  state.brush.last = point;
  requestRender({ canvas: true });
}


function renderAdvancedSettings(box) {
  const panel = $("style-advanced");
  if (!box) { panel.hidden = true; panel.innerHTML = ""; delete panel.dataset.layout; return; }
  panel.hidden = false;
  syncAdvancedFields(panel, box.mode, box);
}

function syncAdvancedFields(panel, mode, values, global = false) {
  const layout = `${currentLanguage}:${mode}:${global}`;
  const attribute = global ? "data-global-advanced-key" : "data-advanced-key";
  const fields = advancedFieldsFor(mode, values);
  if (panel.dataset.layout !== layout) {
    panel.innerHTML = global ? fields.replaceAll("data-advanced-key", attribute) : fields;
    panel.dataset.layout = layout;
    return;
  }
  // Keep live input nodes: replacing them on input releases native drag capture.
  const template = document.createElement("template");
  template.innerHTML = fields;
  for (const source of template.content.querySelectorAll("[data-advanced-key]")) {
    const key = source.dataset.advancedKey;
    const input = panel.querySelector(`[${attribute}="${key}"]`);
    if (!input) continue;
    if (input.value !== source.value) input.value = source.value;
    const output = input.closest(".advanced-setting")?.querySelector("output");
    if (output) output.textContent = `${source.value}${advancedSuffix(key)}`;
  }
}

function advancedFieldsFor(mode, values) {
  const title = advancedCopy(mode);
  const range = (key, labelKey, min, max, fallback, suffix = "") => {
    const value = advancedValue(values, key, fallback);
    return `<label class="advanced-setting"><span class="field-row"><span class="field-label">${escapeHtml(advancedCopy(labelKey))}</span><output>${value}${suffix}</output></span><input type="range" data-advanced-key="${key}" min="${min}" max="${max}" value="${value}" /></label>`;
  };
  let fields = "";
  if (mode === "pixelate") {
    const shape = values?.pixelShape || "square";
    fields = range("pixelFrequency", "frequency", 10, 200, 100)
      + `<label class="advanced-setting"><span class="field-row"><span class="field-label">${advancedCopy("shape")}</span></span><select data-advanced-key="pixelShape"><option value="square" ${shape === "square" ? "selected" : ""}>${advancedCopy("square")}</option><option value="circle" ${shape === "circle" ? "selected" : ""}>${advancedCopy("circle")}</option><option value="diamond" ${shape === "diamond" ? "selected" : ""}>${advancedCopy("diamond")}</option></select></label>`
      + range("pixelIrregularity", "irregularity", 0, 100, 0, "%");
  } else if (mode === "blur") {
    fields = range("blurRadius", "radius", 1, 50, 10, " px")
      + range("blurPasses", "passes", 1, 3, 1, "×");
  } else if (mode === "lines") {
    fields = range("lineCount", "count", 1, 12, 6)
      + range("lineThickness", "thickness", 2, 25, 8, "%")
      + range("lineAngle", "angle", -45, 45, -10, "°");
  } else if (mode === "glow-white") {
    fields = range("glowRadius", "haloSize", 2, 50, 20, " px")
      + range("glowStrength", "haloStrength", 10, 100, 100, "%");
  }
  return fields ? `<div class="style-advanced-heading">✦ ${escapeHtml(title)}</div>${fields}` : "";
}

function advancedSuffix(key) {
  return key === "pixelIrregularity" || key === "lineThickness" || key === "glowStrength" ? "%"
    : key === "blurRadius" || key === "glowRadius" ? " px"
    : key === "blurPasses" ? "×"
    : key === "lineAngle" ? "°" : "";
}

const settingsProcessing = { preview: null, global: null };

function scheduleSettingsProcessing(global = false) {
  const key = global ? "global" : "preview";
  clearTimeout(settingsProcessing[key]);
  if (global) {
    // Stop an older propagation job while the user is choosing a new value.
    state.global.job += 1;
    state.global.queue = [];
  }
  settingsProcessing[key] = setTimeout(() => {
    settingsProcessing[key] = null;
    if (global) { if (state.global.enabled) stageGlobalApply(); }
    else draw();
  }, global ? 180 : 120);
}

function flushSettingsProcessing() {
  const preview = settingsProcessing.preview !== null;
  const global = settingsProcessing.global !== null;
  clearTimeout(settingsProcessing.preview);
  clearTimeout(settingsProcessing.global);
  settingsProcessing.preview = settingsProcessing.global = null;
  if (global && state.global.enabled) stageGlobalApply();
  else if (preview) draw();
}

// Native change fires when a range drag ends (also supports keyboard input).
document.querySelector(".settings").addEventListener("change", (event) => {
  if (event.target.matches('input[type="range"], select')) flushSettingsProcessing();
});

$("style-advanced").addEventListener("input", (event) => {
  const input = event.target.closest("[data-advanced-key]");
  const box = currentFile()?.detections[state.selected];
  if (!input || !box) return;
  const value = input instanceof HTMLSelectElement ? input.value : Number(input.value);
  box[input.dataset.advancedKey] = value;
  const output = input.closest(".advanced-setting")?.querySelector("output");
  if (output) output.textContent = `${value}${advancedSuffix(input.dataset.advancedKey)}`;
  scheduleSettingsProcessing(state.global.enabled);
});

function syncControls() {
  syncTrackingControls();
  const box = currentFile()?.detections[state.selected];
  const enabled = Boolean(box);
  $("add-box").disabled = !currentFile();
  $("style-select").disabled = !enabled;
  $("padding").disabled = !enabled || Boolean(box?.manualBlank);
  $("brush-size").disabled = !enabled;
  $("delete-box").disabled = !enabled;
  $("selected-badge").textContent = enabled ? t("layers.selected", { index: state.selected + 1 }) : t("layers.none");
  syncGlobalControls();
  const activeMode = box?.mode || state.defaultMode;
  if (box) state.defaultMode = box.mode;
  document.querySelectorAll("[data-style-button]").forEach((button) => {
    button.disabled = false;
    button.classList.toggle("active", button.dataset.styleButton === activeMode);
  });
  $("style-select").value = activeMode;
  if (enabled) {
    $("padding").value = box.padding;
  }
  $("padding-value").textContent = `${$("padding").value} px`;
  $("brush-size-value").textContent = `${$("brush-size").value} px`;
  renderAdvancedSettings(box);
  refreshPlayAvailability();
}

function syncTrackingControls() {
  const panel = $("tracking-controls");
  if (!panel) return;
  const item = currentFile();
  state.tracking.history = state.tracking.history.filter((batch) => state.files.some((file) => file.gifId === batch.gifId));
  const frames = state.files.filter((file) => file.kind === "gif-frame" && file.gifId === item?.gifId);
  panel.hidden = !state.tracking.available || item?.kind !== "gif-frame" || frames.length < 2;
  if (state.tracking.gifId !== item?.gifId) {
    state.tracking.gifId = item?.gifId;
    $("tracking-start").value = String((frames[0]?.frameIndex ?? 0) + 1);
    $("tracking-end").value = String((frames.at(-1)?.frameIndex ?? 0) + 1);
    $("tracking-summary").textContent = "";
  }
  const max = (frames.at(-1)?.frameIndex ?? 0) + 1;
  $("tracking-start").max = $("tracking-end").max = String(max);
  $("tracking-run").disabled = !item?.detections[state.selected] || state.tracking.active || state.analysis.active;
  $("tracking-undo").disabled = state.tracking.active || !state.tracking.history.some((batch) => batch.gifId === item?.gifId);
}

function markTrackingFailed(target, batchId) {
  target.trackingLost = batchId;
  if (target.status !== "approved" && target.status !== "rejected") target.status = "pending";
}

async function propagateSelectedLayer() {
  const item = currentFile();
  const source = item?.detections[state.selected];
  if (!source || item.kind !== "gif-frame" || state.tracking.active || state.analysis.active) return;
  const image = await loadImage(item);
  const mask = createMaskCanvas(source, image.naturalWidth, image.naturalHeight, 1);
  if (!mask.getContext("2d").getImageData(0, 0, mask.width, mask.height).data.some((value, index) => index % 4 === 3 && value > 0)) {
    setNotice(t("tracking.empty"), "error"); return;
  }
  const frames = state.files.filter((file) => file.kind === "gif-frame" && file.gifId === item.gifId).sort((a, b) => a.frameIndex - b.frameIndex);
  const start = Number($("tracking-start").value) - 1;
  const end = Number($("tracking-end").value) - 1;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < frames[0].frameIndex || end > frames.at(-1).frameIndex || start > item.frameIndex || end < item.frameIndex) {
    setNotice(t("tracking.range"), "error"); return;
  }
  const method = $("tracking-method").value;
    const direction = $("tracking-direction").value;
    const snapDetections = $("tracking-snap")?.checked ?? true;
  const paths = [];
  if (direction !== "backward") paths.push(frames.filter((frame) => frame.frameIndex > item.frameIndex && frame.frameIndex <= end));
  if (direction !== "forward") paths.push(frames.filter((frame) => frame.frameIndex < item.frameIndex && frame.frameIndex >= start).reverse());
  const total = paths.reduce((count, path) => count + path.length, 0);
  if (!total) { setNotice(t("tracking.range"), "error"); return; }
  const batch = { id: crypto.randomUUID(), gifId: item.gifId, added: [], stopped: [] };
  const seed = structuredClone(source);
  state.tracking.active = true;
  state.tracking.cancel = false;
  state.tracking.history.push(batch);
  const dialog = $("tracking-dialog");
  $("tracking-cancel").disabled = false;
  $("tracking-progress").max = total;
  $("tracking-progress").value = 0;
  $("tracking-progress-text").textContent = t("tracking.progress", { done: 0, total, frame: item.frameIndex + 1 });
  dialog.showModal();
  syncTrackingControls();
  let done = 0;
  let failure = "";
  let failedFrame = null;
  let currentTarget = null;
  let stopped = false;
  let lastReached = null;
  try {
    for (const path of paths) {
      let previous = item;
      let layer = structuredClone(seed);
      let hint = structuredClone(seed);
      for (const target of path) {
        if (state.tracking.cancel) break;
        currentTarget = target;
        $("tracking-progress-text").textContent = t("tracking.progress", { done, total, frame: target.frameIndex + 1 });
        let result = { tracked: true, layer: structuredClone(layer), confidence: 1 };
        if (method === "motion") {
          const response = await fetch("/api/tracking", {
            method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(60000),
            body: JSON.stringify({
              previous: previous.url,
              following: target.url,
              layer,
              method,
              confidence: layer.trackingConfidence ?? 1,
              anchor: item.url,
              anchorLayer: seed,
              hintLayer: hint,
            }),
          });
          result = await response.json();
          if (!response.ok || !result.ok) throw new Error(result.message || "Tracking unavailable");
        }
        if (state.tracking.cancel) break;
        done += 1;
        $("tracking-progress").value = done;
        if (!result.tracked) {
          markTrackingFailed(target, batch.id);
          batch.stopped.push(target);
          failedFrame = target;
          lastReached = target;
          stopped = true;
          break;
        }
        layer = result.layer;
        hint = result.hintLayer || layer;
        if (snapDetections) {
          const snapped = snapLayerToDetections(layer, target);
          if (snapped) layer = { ...layer, polygon: snapped.polygon, brushEdits: snapped.brushEdits, trackingSnap: "detection", trackingSnapScore: snapped.score };
        }
        layer.trackingId = batch.id;
        layer.trackingConfidence = result.confidence;
        layer.trackingOrigin = item.frameIndex;
        const added = inheritGlobalSettings(structuredClone(layer));
        target.detections.push(added);
        delete target.trackingLost;
        if (target.status !== "approved" && target.status !== "rejected") target.status = "edited";
        batch.added.push({ target, layer: added });
        previous = target;
        lastReached = target;
        currentTarget = null;
        // Yield even in fixed-position mode so cancel and progress can render.
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      if (state.tracking.cancel || stopped) break;
    }
  } catch (error) {
    failure = t("tracking.error", { message: error.message });
    if (currentTarget && !batch.stopped.includes(currentTarget)) {
      markTrackingFailed(currentTarget, batch.id);
      batch.stopped.push(currentTarget);
      failedFrame = currentTarget;
      lastReached = currentTarget;
    }
  } finally {
    state.tracking.active = false;
    dialog.close();
    if (!batch.added.length && !batch.stopped.length) state.tracking.history.pop();
    const message = failure || t(state.tracking.cancel ? "tracking.cancelled" : batch.stopped.length ? "tracking.stopped" : "tracking.done", {
      count: batch.added.length, frames: batch.stopped.map((frame) => frame.frameIndex + 1).join(", "),
    });
    $("tracking-summary").textContent = message;
    setNotice(message, failure ? "error" : "");
    renderQueue(); renderLayers(); syncControls(); draw(); updateSingleModeUi();
    // The next tracking pass resumes from the frame this one reached.
    if (!state.tracking.cancel && lastReached) {
      const maxStart = Number($("tracking-start").max) || lastReached.frameIndex + 1;
      $("tracking-start").value = String(Math.min(lastReached.frameIndex + 1, maxStart));
    }
    // If tracking could not continue, focus that frame so the user can restart there.
    const failedIndex = failedFrame ? state.files.indexOf(failedFrame) : -1;
    if (failedIndex >= 0) await showFile(failedIndex);
  }
}

function undoPropagation() {
  const gifId = currentFile()?.gifId;
  const index = state.tracking.history.findLastIndex((batch) => batch.gifId === gifId);
  if (index < 0 || state.tracking.active) return;
  const [batch] = state.tracking.history.splice(index, 1);
  for (const { target, layer } of batch.added) {
    const index = target.detections.indexOf(layer);
    if (index >= 0) { target.detections.splice(index, 1); if (target.status === "edited") target.status = ""; }
  }
  for (const target of batch.stopped) if (target.trackingLost === batch.id) { delete target.trackingLost; if (target.status === "pending") target.status = ""; }
  state.selected = Math.min(state.selected, (currentFile()?.detections.length || 0) - 1);
  $("tracking-summary").textContent = t("tracking.undone");
  renderQueue(); renderLayers(); syncControls(); draw(); updateSingleModeUi();
}

$("tracking-run")?.addEventListener("click", () => propagateSelectedLayer().catch((error) => setNotice(t("tracking.error", { message: error.message }), "error")));
$("tracking-undo")?.addEventListener("click", undoPropagation);
function cancelTracking() { state.tracking.cancel = true; $("tracking-cancel").disabled = true; }
$("tracking-cancel")?.addEventListener("click", cancelTracking);
$("tracking-dialog")?.addEventListener("cancel", (event) => { event.preventDefault(); cancelTracking(); });
fetch("/api/tracking").then((response) => response.ok ? response.json() : null).then((result) => {
  state.tracking.available = result?.ok === true;
  syncTrackingControls();
}).catch(() => {});

const GLOBAL_STYLE_KEYS = ["mode", "padding", "pixelFrequency", "pixelShape", "pixelIrregularity", "blurRadius", "blurPasses", "lineCount", "lineThickness", "lineAngle", "glowRadius", "glowStrength"];

function copyGlobalStyleFrom(source) {
  if (!source) return;
  for (const key of GLOBAL_STYLE_KEYS) {
    if (key in source) state.global[key] = source[key];
  }
}

function globalScopeCounts() {
  let layers = 0;
  let images = 0;
  for (const file of state.files) {
    const count = file.detections?.length || 0;
    if (count) {
      layers += count;
      images += 1;
    }
  }
  return { layers, images };
}

function syncGlobalControls() {
  const toggle = $("global-enabled");
  const enabled = Boolean(toggle?.checked);
  state.global.enabled = enabled;
  const { layers, images } = globalScopeCounts();
  const count = $("global-scope-count");
  if (count) count.textContent = layers ? t("global.scope", { layers, images }) : t("global.scopeEmpty");
  const chip = $("global-mode-chip");
  if (chip) {
    chip.hidden = !enabled;
    chip.textContent = t("global.chip", { layers });
  }
  const switchButton = $("global-toggle");
  if (switchButton) {
    switchButton.classList.toggle("is-on", enabled);
    switchButton.setAttribute("aria-checked", String(enabled));
  }
  const scope = document.querySelector(".global-scope");
  if (scope) scope.classList.toggle("is-on", enabled);
  const stateLabel = $("global-switch-state");
  if (stateLabel) stateLabel.textContent = enabled ? "ON" : "OFF";
}

function applyCensorMode(mode) {
  state.defaultMode = mode;
  $("style-select").value = mode;
  const box = currentFile()?.detections[state.selected];
  if (box) { box.mode = mode; if (state.global.enabled) stageGlobalApply(); else draw(); }
  renderLayers();
  syncControls();
  persistSettings();
}
$("style-select").addEventListener("change", (event) => applyCensorMode(event.target.value));
document.querySelectorAll("[data-style-button]").forEach((button) => button.addEventListener("click", () => applyCensorMode(button.dataset.styleButton)));
$("padding").addEventListener("input", (event) => { $("padding-value").textContent = `${event.target.value} px`; updateSelected("padding", Number(event.target.value), true); });
$("global-enabled").addEventListener("change", (event) => {
  state.global.enabled = event.target.checked;
  if (state.global.enabled) {
    // Global mode mirrors the layer the user is looking at, not a separate
    // set of settings: copy its censorship config before applying it.
    copyGlobalStyleFrom(currentFile()?.detections?.[state.selected]);
    stageGlobalApply();
  } else {
    // Disabling stops any in-flight propagation; already-restyled layers keep
    // their values (no destructive rollback).
    state.global.job += 1;
    state.global.queue = [];
  }
  syncControls();
});
$("brush-size").addEventListener("input", (event) => { $("brush-size-value").textContent = `${event.target.value} px`; });
$("threshold").addEventListener("input", (event) => { $("threshold-value").textContent = `${event.target.value}%`; });
$("mask-threshold").addEventListener("input", (event) => { $("mask-threshold-value").textContent = `${event.target.value}%`; });
$("mask-inset").addEventListener("input", (event) => {
  const value = Number(event.target.value);
  $("mask-inset-value").textContent = `${value} px`;
  currentFile()?.detections.filter((box) => box.source === "auto").forEach((box) => { box.maskInset = value; });
  scheduleSettingsProcessing();
});
function updateSelected(key, value, deferred = false) { const box = currentFile()?.detections[state.selected]; if (!box) return; box[key] = value; if (deferred) scheduleSettingsProcessing(state.global.enabled); else if (state.global.enabled) stageGlobalApply(); else draw(); }

/** Rewrite style-related fields on every layer of every queued image.
 *  Geometry (polygon, brushEdits, manualBlank, visible) is never touched,
 *  so hand-drawn work survives a global restyle. */
function applyGlobalToAllLayers() {
  let count = 0;
  for (const file of state.files) {
    for (const box of file.detections || []) {
      applyGlobalToBox(box);
      count += 1;
    }
  }
  return count;
}

// New layers inherit the current style only while global settings are enabled.
function inheritGlobalSettings(box) {
  if (state.global.enabled) applyGlobalToBox(box);
  return box;
}

function applyGlobalToBox(box) {
  box.mode = state.global.mode;
  box.padding = state.global.padding;
  box.pixelFrequency = state.global.pixelFrequency;
  box.pixelShape = state.global.pixelShape;
  box.pixelIrregularity = state.global.pixelIrregularity;
  box.blurRadius = state.global.blurRadius;
  box.blurPasses = state.global.blurPasses;
  box.lineCount = state.global.lineCount;
  box.lineThickness = state.global.lineThickness;
  box.lineAngle = state.global.lineAngle;
  box.glowRadius = state.global.glowRadius;
  box.glowStrength = state.global.glowStrength;
}

function refreshAfterGlobalApply(count) {
  renderLayers();
  syncControls();
  draw();
  renderQueue();
  setNotice(count ? t("global.applied", { count }) : t("global.empty"));
}

/** Staged propagation: preview on the current image now, rest over time.
 *
 *  Moving a global slider rewrites only the visible image synchronously so
 *  the preview feels instant. Remaining queue entries are restyled in small
 *  idle-time chunks (or ~60ms timer slices where idle callbacks are
 *  unavailable). Each new global edit cancels the previous job and restarts
 *  from the current values, so rapid slider drags never pile up work. */
function stageGlobalApply() {
  clearTimeout(settingsProcessing.global);
  settingsProcessing.global = null;
  const job = ++state.global.job;
  const current = currentFile();
  copyGlobalStyleFrom(current?.detections?.[state.selected] || current?.detections?.[0]);
  if (current?.detections?.length) {
    for (const box of current.detections) applyGlobalToBox(box);
    renderLayers();
    syncControls();
    draw();
  }
  const rest = state.files.filter((file) => file !== current && file.detections?.length);
  state.global.queue = rest;
  if (!rest.length) {
    setNotice(current?.detections?.length ? t("global.previewing", { total: state.files.length }) : t("global.empty"));
    renderQueue();
    return;
  }
  setNotice(t("global.propagating", { done: 0, total: rest.length }));
  scheduleGlobalChunk(job);
}

function scheduleGlobalChunk(job) {
  const pump = (deadline) => {
    if (job !== state.global.job) return;
    const start = performance.now();
    const budget = typeof deadline?.timeRemaining === "function" ? Math.max(1, deadline.timeRemaining()) : 8;
    let processed = 0;
    while (state.global.queue.length && (processed === 0 || performance.now() - start < budget)) {
      const file = state.global.queue.shift();
      for (const box of file.detections || []) applyGlobalToBox(box);
      processed += 1;
    }
    const remaining = state.global.queue.length;
    const total = state.files.filter((file) => file.detections?.length).length;
    if (remaining) {
      setNotice(t("global.propagating", { done: total - remaining, total }));
      if (typeof requestIdleCallback === "function") requestIdleCallback(pump, { timeout: 120 });
      else setTimeout(() => pump(), 60);
    } else if (job === state.global.job) {
      renderLayers();
      syncControls();
      draw();
      renderQueue();
      setNotice(t("global.applied", { count: total }));
    }
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(pump, { timeout: 120 });
  else setTimeout(() => pump(), 60);
}

$("add-box").addEventListener("click", () => {
  const item = currentFile(); if (!item) return;
  createManualLayer(item); renderLayers(); draw(); syncControls(); renderQueue();
});

$("play-preview").addEventListener("click", togglePlayback);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && state.playback.active) stopPlayback();
});

$("delete-box").addEventListener("click", () => {
  const item = currentFile();
  if (!item || state.selected < 0) return;
  item.detections.splice(state.selected, 1);
  state.selected = Math.min(state.selected, item.detections.length - 1);
  renderLayers();
  draw();
  syncControls();
  renderQueue();
});

$("choose-single").addEventListener("click", () => $("single-image-input").click());
$("single-image-input").addEventListener("change", async (event) => {
  if (state.playback.active) stopPlayback({ restore: false });
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (!mimeFromName(file.name)) { setNotice(t("notice.noImages"), "error"); return; }
  if (!state.files.length) {
    state.singleMode = true;
    state.inputHandle = null;
    state.outputHandle = null;
  }
  if (isGifFile(file) || isVideoFile(file)) {
    try {
      const title = t(isVideoFile(file) ? "video.expanding" : "gif.expanding");
      const items = await withGifExpandingNotice(file.name, (count) => expandGifIntake([file], { onFrameCount: count, onFrameTotal: count }), title);
      if (items.length) {
        state.queueSelection.clear();
        state.files.push(...items);
        state.selected = -1;
        state.brush = null;
        updateSingleModeUi();
        renderQueue();
        // Leave the canvas on the first frame of the GIF that was just loaded.
        if (state.files.length) await showFile(state.files.length - items.length);
        setNotice(t(isVideoFile(file) ? "video.ready" : "notice.gifReady", { count: items.length }));
        updateSingleModeUi();
        return;
      }
    } catch (error) {
      if (error?.name !== "AbortError") setNotice(error.message, "error");
    }
  } else {
    state.queueSelection.clear();
    state.files.push(makeFile(file));
  }
  state.selected = -1;
  state.brush = null;
  clearNotice();
  updateSingleModeUi();
  renderQueue();
  if (state.files.length) await showFile(state.files.length - 1);
  updateSingleModeUi();
});

$("choose-input").addEventListener("click", async () => {
  try {
    const handle = await pickFolder({ includeVideo: true });
    if (state.playback.active) stopPlayback({ restore: false });
    await startFolderLoading(handle.name);
    const files = await readImageFolder(handle, { includeVideo: true });
    state.inputHandle = handle;
    state.singleMode = false;
    state.files.forEach((item) => URL.revokeObjectURL(item.url));
    state.gifs.clear();
    state.queueSelection.clear();
    const animatedFiles = files.filter((file) => isGifFile(file) || isVideoFile(file));
    const stillFiles = files.filter((file) => !isGifFile(file) && !isVideoFile(file));
    state.files = stillFiles.map(makeFile);
    state.current = -1;
    state.selected = -1;
    renderQueue();
    // Expand GIFs after stills are visible, streaming frames into the queue
    // with the loading dialog counting progress.
    for (const file of animatedFiles) {
      $("folder-loading-title").textContent = t(isVideoFile(file) ? "video.expanding" : "gif.expanding");
      $("folder-loading-name").textContent = file.name;
      updateGifLoading(0);
      let expandedCount = 0;
      let decodedTotal = 0;
      const items = await expandGifIntake([file], {
        onFrameCount: () => {
          expandedCount += 1;
          updateGifLoading(expandedCount, decodedTotal);
        },
        onFrameTotal: (total) => { decodedTotal = total; },
      });
      state.files.push(...items);
      state.files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      renderQueue();
    }
    state.files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    $("input-name").textContent = state.inputHandle.name;
    $("choose-output").disabled = !writableFolder(state.inputHandle);
    $("detect-all").disabled = false;
    $("save-all").disabled = false;
    clearNotice(); updateSingleModeUi(); renderQueue();
    if (state.files.length) await showFile(0);
    else if (state.gifs.size) setNotice(t("notice.analysisDone"));
    else setNotice(t("notice.noImages"), "error");
  } catch (error) { if (error.name !== "AbortError") setNotice(error.message, "error"); }
  finally { $("folder-loading").close(); }
});

function mimeFromName(name) { const ext = name.split(".").pop().toLowerCase(); return ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", bmp: "image/bmp", avif: "image/avif", mp4: "video/mp4" })[ext] || ""; }

$("choose-output").addEventListener("click", async () => { try { state.outputHandle = await pickFolder(); $("output-name").textContent = t("toolbar.outputName", { name: state.outputHandle.name }); } catch (error) { if (error.name !== "AbortError") setNotice(error.message, "error"); } });
$("previous").addEventListener("click", () => showFile(state.current - 1));
$("next").addEventListener("click", () => showFile(state.current + 1));
$("reject").addEventListener("click", () => { if (!currentFile()) return; currentFile().status = "rejected"; renderQueue(); moveNext(); });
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

async function saveApprovedItems() {
  const approved = state.files.filter((file) => file.status === "approved");
  if (!approved.length) { setNotice(t("notice.saveAtLeast")); return false; }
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
  try {
    const response = await fetch("/api/gif/assemble", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ loop: record.loop, quality: 90, targetBytes, frames }),
    });
    result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.message || "GIF assembly failed.");
    result = { ...result, blob: dataUrlToBlob(result.dataUrl) };
  } catch (serverError) {
    console.warn("Server GIF assembly unavailable; using the browser encoder.", serverError);
    result = null;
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
      const blob = tools.encodeGif(encodeFrames, { width, height, loop: record.loop });
      attempts += 1;
      if ((!targetBytes || blob.size <= targetBytes) && (!best || blob.size > best.blob.size)) best = { blob, width, height, encoder: "gifenc" };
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
  $("gif-export-result").textContent = `${record.name}: ${result.width} × ${result.height} · ${(result.blob.size / 1000000).toFixed(2)} MB`;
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
  // Mark everything approved in one step, then run the normal save flow
  // immediately (per user choice: approve + save now, no second click).
  for (const file of pending) file.status = "approved";
  renderQueue();
  updateProgress();
  updateSingleModeUi();
  await saveApprovedItems();
});
$("save-single").addEventListener("click", async () => {
  const item = currentFile();
  if (!item) return;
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
      renderQueue();
      onOneSaved(1);
      setNotice(t("notice.savedOne"));
    });
  } catch (error) {
    setNotice(error.message, "error");
  }
});
$("detect-all").addEventListener("click", () => detectAll());
$("detect-single").addEventListener("click", () => detectCurrent());
if ($("unload-model")) {
  $("unload-model").addEventListener("click", async () => {
    if (state.analysis.active) return;
    try {
      await window.__censorStationWebDetector?.unload?.();
    } catch (error) {
      console.warn("Could not unload the browser detector.", error);
    }
    let serverOk = true;
    try {
      const response = await fetch("/api/model/unload", { method: "POST" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok === false) throw new Error(result.message || "Unload failed.");
    } catch (error) {
      serverOk = false;
      console.warn("Server model unload unavailable; the browser session was still released.", error);
    }
    setNotice(t(serverOk ? "notice.modelUnloaded" : "notice.modelUnloadServerDown"));
  });
}

/** Analyze one queue entry: the image currently shown in the editor. */
async function detectCurrent() {
  const item = currentFile();
  if (!item || state.analysis.active) return;
  startAnalysisProgress(1);
  updateSingleModeUi();
  setNotice(t("notice.analyzingImage"));
  try {
    startAnalysisStep(1, 0);
    await detectFile(item);
    updateAnalysisProgress(1, 1);
    if (item.detections.length && state.selected < 0) state.selected = 0;
    renderLayers();
    syncControls();
    draw();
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
  if (!state.files.length || state.analysis.active) return;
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
      if (state.current === index) {
        state.selected = item.detections.length
          ? Math.min(Math.max(state.selected, 0), item.detections.length - 1)
          : -1;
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
    if (state.files.length && state.current < 0) await showFile(0);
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
  const blob = await new Promise((resolve) => canvasToBlob(image, resolve));
  const dataUrl = await blobToDataUrl(blob);
  let result;
  const webDetector = window.__censorStationWebDetector;
  if (webDetector?.isAvailable()) {
    try {
      result = { ok: true, detections: (await webDetector.detect(image, { threshold, classes, maskThreshold })).detections };
    } catch (webError) {
      console.warn("Browser detector unavailable; falling back to the local server.", webError);
    }
  }
  if (!result) {
    const response = await fetch("/api/detect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dataUrl, mime: blob.type, threshold, classes }) });
    result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.message || result.hint || "Detector no disponible.");
  }
  return (result.detections || []).map((detection) => inheritGlobalSettings({
    polygon: detection.polygon || [],
    mode: "pixelate", padding: Number($("padding").value), maskInset: Number($("mask-inset").value), source: "auto", class: detection.class, score: detection.score, brushEdits: [], visible: true,
  }));
}

async function detectFile(item, { throwOnError = false } = {}) {
  await loadImage(item);
  try {
    item.detections = await fetchDetections(item.image, {
      threshold: Number($("threshold").value) / 100,
      maskThreshold: Number($("mask-threshold").value) / 100,
      classes: selectedClasses(),
    });
  } catch (error) {
    if (throwOnError) throw error;
    if (!item.analyzed) setNotice(t("notice.detectorUnavailable", { message: error.message }), "error");
  }
  item.analyzed = true;
}

removeLegacyQueueSelectionUi();

function canvasToBlob(image, callback) { const temporary = document.createElement("canvas"); temporary.width = image.naturalWidth; temporary.height = image.naturalHeight; temporary.getContext("2d").drawImage(image, 0, 0); temporary.toBlob(callback, "image/jpeg", .93); }
function blobToDataUrl(blob) { return new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(blob); }); }
function dataUrlToBlob(dataUrl) { const match = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl || ""); if (!match) throw new Error("El optimizador devolvió una imagen inválida."); const binary = atob(match[2]); const bytes = new Uint8Array(binary.length); for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index); return new Blob([bytes], { type: match[1] }); }

async function createCensoredOutput(item) {
  flushSettingsProcessing();
  await loadImage(item);
  const output = document.createElement("canvas"); output.width = item.image.naturalWidth; output.height = item.image.naturalHeight; const outputCtx = output.getContext("2d"); outputCtx.drawImage(item.image, 0, 0);
  for (const box of item.detections) if (box.visible !== false) renderSavedBox(outputCtx, item.image, box);
  if (item.kind === "gif-frame") {
    const blob = await new Promise((resolve) => output.toBlob(resolve, "image/png"));
    const name = `${item.gifName.replace(/\.[^.]+$/, "")}_f${String(item.frameIndex).padStart(4, "0")}_censored.png`;
    return { blob, name };
  }
  const blob = await new Promise((resolve) => output.toBlob(resolve, mimeFromName(item.name) || "image/jpeg", .95));
  const name = `${item.name.replace(/(\.[^.]+)?$/, "")}_censored${item.name.match(/\.[^.]+$/)?.[0] || ".jpg"}`;
  return { blob, name };
}

async function saveItem(item) {
  const { blob, name } = await createCensoredOutput(item);
  if (writableFolder(state.outputHandle) || writableFolder(state.inputHandle)) {
    const directory = state.outputHandle || await state.inputHandle.getDirectoryHandle("censored", { create: true });
    const handle = await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
  } else downloadBlob(blob, name);
}

function createCensoredLayer(image, box, width, height) {
  const scale = width / image.naturalWidth;
  const mask = createMaskCanvas(box, width, height, scale);
  if (box.mode === "glow-white") {
    const effect = document.createElement("canvas");
    effect.width = width;
    effect.height = height;
    const target = effect.getContext("2d");
    // Use the finished mask, including brush additions and erasures.
    // White source-in also normalizes the RGB of the erased mask edges.
    const maskCtx = mask.getContext("2d");
    maskCtx.globalCompositeOperation = "source-in";
    maskCtx.fillStyle = "#fff";
    maskCtx.fillRect(0, 0, width, height);
    const radius = advancedValue(box, "glowRadius", 20) * scale;
    target.globalAlpha = advancedValue(box, "glowStrength", 100) / 100;
    target.filter = `blur(${radius}px)`;
    target.drawImage(mask, 0, 0);
    target.drawImage(mask, 0, 0);
    target.filter = `blur(${radius * .4}px)`;
    target.drawImage(mask, 0, 0);
    target.filter = "none";
    // Restore a fully opaque core after drawing the exterior halo.
    target.globalAlpha = 1;
    target.drawImage(mask, 0, 0);
    return effect;
  }
  const effect = createEffectLayer(image, box, width, height);
  const effectCtx = effect.getContext("2d");
  effectCtx.globalCompositeOperation = "destination-in";
  effectCtx.drawImage(mask, 0, 0);
  return effect;
}

function renderSavedBox(outputCtx, image, box) {
  outputCtx.drawImage(createCensoredLayer(image, box, image.naturalWidth, image.naturalHeight), 0, 0);
}

async function moveNext() { updateProgress(); if (state.current < state.files.length - 1) await showFile(state.current + 1); }
function updateProgress() { const done = state.files.filter((file) => file.status === "approved").length; const progressDetail = $("progress-detail"); const progressBar = $("progress-bar"); const progressLabel = $("progress-label"); if (progressDetail) progressDetail.textContent = t("progress.detail", { count: done, total: state.files.length }); if (progressBar) progressBar.style.width = state.files.length ? `${done / state.files.length * 100}%` : "0%"; if (progressLabel) progressLabel.textContent = state.files.length ? (done === 1 ? t("progress.one") : t("progress.many", { count: done })) : t("progress.none"); }

function optimizerCurrentFile() { return state.optimizer.files[state.optimizer.current]; }
function setOptimizerNotice(message, type = "") { const notice = $("optimizer-notice"); notice.textContent = message; notice.className = `notice ${type}`.trim(); }
function clearOptimizerNotice() { $("optimizer-notice").className = "notice hidden"; }
function makeOptimizerFile(file) { return { file, name: file.name, url: URL.createObjectURL(file), image: null, optimizedBlob: null, optimizedImage: null, optimizedUrl: "", optimizedSize: 0, optimizedMime: "", optimizedExtension: "" }; }
function formatBytes(bytes) { if (!bytes) return "—"; if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`; return `${(bytes / 1024 / 1024).toFixed(2)} MB`; }
function optimizerStatus(item) { return item.optimizedBlob ? t("optimizer.ready") : t("optimizer.pending"); }

async function readImageFolder(handle, { includeVideo = false } = {}) {
  const files = [];
  for await (const entry of handle.values()) {
    if (entry.kind !== "file" || !mimeFromName(entry.name) || (!includeVideo && isVideoFile(entry))) continue;
    files.push(await entry.getFile());
    updateFolderLoading(files.length);
    if (files.length % 20 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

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
  const sourceDataUrl = await blobToDataUrl(item.file);
  const response = await fetch("/api/optimize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      dataUrl: sourceDataUrl,
      mime: item.file.type || mimeFromName(item.name),
      format: $("optimizer-format").value,
      quality: Number($("optimizer-quality").value),
      lossless: $("optimizer-lossless").checked,
    }),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.message || result.hint || "El optimizador no está disponible.");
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

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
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

function collectSettings() {
  const value = (id) => Number($(id).value);
  return {
    defaultMode: state.defaultMode,
    global: {
      enabled: Boolean($("global-enabled")?.checked),
      mode: state.global.mode,
      padding: state.global.padding,
      pixelFrequency: state.global.pixelFrequency,
      pixelShape: state.global.pixelShape,
      pixelIrregularity: state.global.pixelIrregularity,
      blurRadius: state.global.blurRadius,
      blurPasses: state.global.blurPasses,
      lineCount: state.global.lineCount,
      lineThickness: state.global.lineThickness,
      lineAngle: state.global.lineAngle,
      glowRadius: state.global.glowRadius,
      glowStrength: state.global.glowStrength,
    },
    brushSize: value("brush-size"),
    padding: value("padding"),
    threshold: value("threshold"),
    maskThreshold: value("mask-threshold"),
    maskInset: value("mask-inset"),
    gifTargetSize: value("gif-target-size"),
    classes: Object.fromEntries(CLASS_OPTIONS.map(({ value: key, enabled }) => [key, Boolean(enabled)])),
    tracking: {
      direction: $("tracking-direction").value,
      method: $("tracking-method").value,
      snap: $("tracking-snap").checked,
    },
    optimizer: {
      format: $("optimizer-format").value,
      quality: Number($("optimizer-quality").value),
      lossless: $("optimizer-lossless").checked,
    },
  };
}

function persistSettings() {
  return saveSettings(collectSettings());
}

function applyStoredSettings() {
  const settings = loadSettings();
  state.defaultMode = settings.defaultMode;
  Object.assign(state.global, settings.global);
  for (const option of CLASS_OPTIONS) {
    if (typeof settings.classes[option.value] === "boolean") option.enabled = settings.classes[option.value];
  }
  const setValue = (id, value) => { const element = $(id); if (element) element.value = String(value); };
  setValue("brush-size", settings.brushSize);
  setValue("padding", settings.padding);
  setValue("threshold", settings.threshold);
  setValue("mask-threshold", settings.maskThreshold);
  setValue("mask-inset", settings.maskInset);
  setValue("gif-target-size", settings.gifTargetSize);
  setValue("tracking-direction", settings.tracking.direction);
  setValue("tracking-method", settings.tracking.method);
  $("tracking-snap").checked = settings.tracking.snap;
  setValue("optimizer-format", settings.optimizer.format);
  setValue("optimizer-quality", settings.optimizer.quality);
  $("optimizer-lossless").checked = settings.optimizer.lossless;
  $("global-enabled").checked = settings.global.enabled;
  $("threshold-value").textContent = `${settings.threshold}%`;
  $("mask-threshold-value").textContent = `${settings.maskThreshold}%`;
  $("mask-inset-value").textContent = `${settings.maskInset} px`;
  renderGifTargetSize();
  window.dispatchEvent(new CustomEvent("censor-global-state", { detail: settings.global.enabled }));
}

window.addEventListener("resize", () => { if (state.playback.active) return; if (currentFile()?.image) { fitCanvas(currentFile()); draw(); } });
if (Number($("threshold").value) === 35) {
  $("threshold").value = "85";
  $("threshold-value").textContent = "85%";
}
applyStoredSettings();
applyLanguage();
syncControls();
document.addEventListener("change", persistSettings);
window.addEventListener("pagehide", persistSettings);
window.__censorStationState = state;
