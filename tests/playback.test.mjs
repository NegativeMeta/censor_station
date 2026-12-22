import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const appSource = ["app", "modules/playback", "modules/tracking"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");
const editorSource = readFileSync(new URL("../src/components/EditorPanel.jsx", import.meta.url), "utf8");
const stylesSource = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");

test("the editor exposes a play control for GIF frames", () => {
  assert.match(editorSource, /id="play-preview"/);
  assert.match(editorSource, /id="play-preview-label"/);
  assert.match(stylesSource, /\.play-preview/);
});

test("playback paints every frame with its own censorship layers", () => {
  assert.match(appSource, /function paintFrame\(item\)/);
  assert.match(appSource, /item\.detections\.forEach\(\(box\) => \{ if \(box\.visible !== false\) drawDetection\(box, item\); \}\);/);
  assert.match(appSource, /function togglePlayback\(\)/);
  assert.match(appSource, /state\.playback\.index = \(state\.playback\.index \+ 1\) % state\.playback\.frames\.length/);
});

test("playback uses each frame delay and can be stopped", () => {
  assert.match(appSource, /frame\.frameDelay/);
  assert.match(appSource, /function stopPlayback\(\{ restore = true \} = \{\}\)/);
  assert.match(appSource, /const pausedIndex = frames\[state\.playback\.index\]/);
  assert.match(appSource, /selectQueueItem\(pausedIndex\)/);
});

test("play, pause, play resumes the visible clip frame even with other files queued", async () => {
  const clip = [0, 1, 2, 3].map(frameIndex => ({ kind: "gif-frame", gifId: "a", frameIndex }));
  const state = {
    files: [{}, ...clip], current: 2, selected: -1, queueSelection: new Set(),
    analysis: {}, tracking: {}, playback: { active: false, token: 0 },
  };
  const painted = [];
  let tick;
  const context = {
    state, currentFile: () => state.files[state.current],
    showFile(index) { state.current = index; },
    async loadImage() {}, fitCanvas() {}, paintFrame(frame) { painted.push(frame.frameIndex); },
    setTimeout(fn) { tick = fn; return 1; }, clearTimeout() {},
    $: () => ({ classList: { add() {}, remove() {}, toggle() {} }, dataset: {}, setAttribute() {} }),
    t: key => key,
  };
  vm.runInNewContext(appSource.slice(appSource.indexOf("function selectQueueItem("), appSource.indexOf("function queueAnalysisTargets("))
    + appSource.slice(appSource.indexOf("function playbackFrames("), appSource.indexOf("return { refreshPlayAvailability, stopPlayback, togglePlayback")), context);
  await context.togglePlayback();
  await tick();
  await context.togglePlayback();
  assert.equal(state.current, 3);
  assert.deepEqual([...state.queueSelection], [3]);
  await context.togglePlayback();
  await tick();
  await tick();
  assert.deepEqual(painted, [1, 2, 2, 3, 0]);
});

test("completed tracking lands on the range endpoint and a loss still selects the repair frame", () => {
  const context = {};
  vm.runInNewContext(appSource.slice(appSource.indexOf("function trackingDestination("),
    appSource.indexOf("function isInteractiveGifFrame(")), context);
  const frames = Array.from({ length: 10 }, (_, frameIndex) => ({ frameIndex }));
  const args = { frames, start: 2, end: 8, complete: true };
  for (const direction of ["forward", "both", "backward"]) {
    assert.equal(context.trackingDestination({ ...args, direction }), frames[direction === "backward" ? 2 : 8]);
    assert.equal(context.trackingDestination({ ...args, direction, complete: false, resumeFrame: frames[5] }), frames[5]);
  }
  assert.equal(context.trackingDestination({ ...args, complete: false }), null);
});
