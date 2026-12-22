import { state } from "./store.js";
import { t } from "./i18n.js";

export function createPlayback({
  $, setNotice, selectQueueItem, renderLayers, loadImage, currentFile, showFile,
  fitCanvas, draw, paintFrame, syncControls
}) {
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
    const pausedIndex = frames[state.playback.index] ? state.files.indexOf(frames[state.playback.index]) : -1;
    const savedIndex = state.playback.savedIndex;
    const savedSelected = state.playback.savedSelected;
    state.playback.frames = [];
    state.playback.savedIndex = -1;
    state.playback.savedSelected = -1;
    $("canvas-wrap").classList.remove("playing");
    updatePlayButton();
    refreshPlayAvailability();
    if (restore && pausedIndex >= 0) {
      // The user stopped the preview: keep the frame that is on screen instead of
      // jumping back to the frame where playback started.
      return selectQueueItem(pausedIndex);
    } else if (restore && savedIndex >= 0 && state.files[savedIndex]) {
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
      return stopPlayback();
    }
    if (state.tracking.active || state.analysis.active) return;
    const frames = playbackFrames();
    if (frames.length < 2) return;
    const startIndex = frames.indexOf(currentFile());
    if (startIndex < 0) return;
    const savedIndex = state.current;
    const savedSelected = state.selected;
    const token = ++state.playback.token;
    try {
      await loadImage(frames[startIndex]);
    } catch (error) {
      setNotice(t("play.loadError", { message: error.message || String(error) }), "error");
      return;
    }
    if (token !== state.playback.token || state.playback.active) return;
    state.playback.active = true;
    state.playback.frames = frames;
    state.playback.index = startIndex;
    state.playback.savedIndex = savedIndex;
    state.playback.savedSelected = savedSelected;
    fitCanvas(frames[startIndex]);
    $("canvas-wrap").classList.add("playing");
    $("add-box").disabled = true;
    $("delete-box").disabled = true;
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
      // Decode the next image during the current frame's display time.
      const next = frames[(state.playback.index + 1) % frames.length];
      const ready = loadImage(next).then(() => null, error => error);
      state.playback.timer = setTimeout(async () => {
        const error = await ready;
        if (!state.playback.active || token !== state.playback.token) return;
        if (error) {
          stopPlayback();
          setNotice(t("play.loadError", { message: error.message }), "error");
          return;
        }
        state.playback.index = (state.playback.index + 1) % state.playback.frames.length;
        step();
      }, delay);
    };
    step();
  }

  return { refreshPlayAvailability, stopPlayback, togglePlayback };
}
