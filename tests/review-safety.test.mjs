import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { mergeDetections, exportWarnings } from "../public/modules/review.js";
import { draftKey, matchesDraft, snapshot } from "../public/modules/drafts.js";

const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const polygon = [[0, 0], [12, 0], [12, 12], [0, 12]];
const box = { source: "auto", class: "a", polygon };

test("reanalysis preserves user layers, suppresses duplicates and refreshes untouched detections", () => {
  const saved = [
    { ...box, brushEdits: [{ mode: "erase" }] }, { source: "manual" },
    { ...box, trackingId: "tracked" }, { ...box, editedByUser: true }, { ...box, visible: false },
  ];
  const fresh = { ...box, class: "b" };
  const result = mergeDetections([...saved, { ...box, class: "stale" }], [box, fresh]);
  assert.deepEqual(result, [fresh, ...saved]);
  assert.equal(result[1], saved[0]);
});

test("export checks every frame of affected clips even after bulk approval", () => {
  const frame = { kind: "gif-frame", gifId: "g", status: "approved", detections: [box] };
  const unsafe = [
    { ...frame, trackingLost: { a: "batch" } },
    { ...frame, detections: [] },
    { ...frame, detections: [{ ...box, visible: false }] },
    { ...frame, detections: [{ manualBlank: true, brushEdits: [{ mode: "erase" }] }] },
  ];
  const painted = { ...frame, detections: [{ manualBlank: true, brushEdits: [{ mode: "add" }] }] };
  const files = [...unsafe, frame, painted, { ...frame, gifId: "elsewhere", detections: [] }];
  assert.deepEqual(exportWarnings(files, new Set(["g"])), unsafe);
});

test("drafts use the exact source content and omit media, URLs and handles", async () => {
  const key = await draftKey(new Blob(["AB"]));
  assert.notEqual(key, await draftKey(new Blob(["AC"])));
  assert.equal(key, await draftKey(new Blob(["AB"])));
  const frames = [0, 1].map(frameIndex => ({
    frameIndex, frameDelay: 80, file: {}, url: "hidden", image: {}, detections: [box],
  }));
  const draft = snapshot(frames, frames[1]);
  assert.equal(draft.index, 1);
  assert.equal(matchesDraft(frames, draft), true);
  assert.equal(matchesDraft(frames.slice(1), draft), false);
  assert.equal(matchesDraft([...frames].reverse(), draft), false);
  for (const field of ["url", "image", "file"]) assert.ok(!(field in draft.frames[0]));
});

test("decoded image cache stays bounded while keeping the selected frame", async () => {
  const frames = Array.from({ length: 50 }, () => ({ kind: "gif-frame" }));
  const context = { state: { playback: { frames: [] } }, currentFile: () => frames[0], loadTrackingImage: async () => ({}) };
  vm.runInNewContext(app.slice(app.indexOf("const decodedFrames"), app.indexOf("function currentFile()")), context);
  for (const frame of frames) await context.loadImage(frame);
  assert.equal(frames.filter(frame => frame.image).length, 8);
  assert.ok(frames[0].image && frames.at(-1).image);
});
