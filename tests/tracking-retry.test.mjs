import * as history from "../public/modules/history.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = ["app", "modules/tracking"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");

function functionBlock(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Missing ${start}`);
  return source.slice(from, to);
}

function trackingContext() {
  const values = {
    "tracking-start": { value: "5" },
    "tracking-end": { value: "10" },
  };
  const context = {
    $: (id) => values[id],
    values,
    console: { warn() {} },
  };
  vm.runInNewContext([
    functionBlock("function normalizeTrackingRange", "async function propagateSelectedLayer"),
  ].join("\n"), context);
  return Object.assign(context, history);
}

test("independent tracks from one source frame survive retries and undo", () => {
  const ctx = trackingContext();
  const a = { trackingId: "first", trackingOrigin: 0, trackKey: "A" };
  const b = { trackingId: "second", trackingOrigin: 0, trackKey: "B" };
  const target = { detections: [a, b], status: "edited" };
  const stale = ctx.collectSupersededTrackingLayers([[target]], { trackKey: "B" }, { frameIndex: 0 });
  assert.equal(stale.length, 1);
  assert.equal(stale[0].layer, b);
  const batch = { id: "third", gifId: "clip", trackKey: "B", before: new Map(), added: [], stopped: [] };
  ctx.rememberFrame(target, batch);
  const layer = { ...b, trackingId: batch.id };
  target.detections.push(layer);
  batch.added.push({ target, layer });
  ctx.removeSupersededTrackingLayers(stale, batch);
  assert.deepEqual(target.detections, [a, layer]);
  ctx.undoLastPropagation([batch], "clip");
  assert.deepEqual(target.detections, [a, b]);
});

test("repairing one track keeps the warning for another lost track", () => {
  const ctx = trackingContext();
  const target = { detections: [] };
  for (const trackKey of ["A", "B"]) ctx.markTrackingFailed(target, { trackKey, id: trackKey, before: new Map() });
  ctx.resolveTrackingLoss(target, "B");
  assert.equal(target.trackingLost.A, "A");
  ctx.resolveTrackingLoss(target, "A");
  assert.equal(target.trackingLost, undefined);
});

test("re-propagation includes the edited source frame when the old range started after it", () => {
  const context = trackingContext();
  const frames = Array.from({ length: 10 }, (_, frameIndex) => ({ frameIndex }));
  const range = context.normalizeTrackingRange({ frameIndex: 2 }, frames);
  assert.deepEqual({ ...range }, { start: 2, end: 9 });
  assert.equal(context.values["tracking-start"].value, "3");
});

test("re-propagation replaces only the previous tracked layer, keeping newer edits", () => {
  const context = trackingContext();
  const oldLayer = { id: "old", trackingId: "batch-old", trackingOrigin: 0 };
  const otherLayer = { id: "other", trackingId: "batch-other", trackingOrigin: 1 };
  const target = { detections: [oldLayer, otherLayer], status: "edited" };
  const stale = context.collectSupersededTrackingLayers([[target]], { trackingId: "batch-old", trackingOrigin: 0, frameIndex: 2 }, { frameIndex: 2 });
  assert.equal(stale.map(({ layer }) => layer.id).join(","), "old");
  const newLayer = { id: "new", trackingId: "batch-new", trackingOrigin: 2 };
  target.detections.push(newLayer);
  context.removeSupersededTrackingLayers(stale, { added: [{ target, layer: newLayer }] });
  assert.deepEqual(target.detections.map((layer) => layer.id), ["other", "new"]);
  assert.equal(target.status, "edited");
});

test("undo rolls back the last pass across the clip, including replacements and stops", () => {
  const context = trackingContext();
  const old = { trackingId: "old" };
  const manual = { id: "manual" };
  const first = { detections: [old, manual], status: "edited" };
  const last = { detections: [], status: "pending", trackingLost: "old" };
  const stopped = { detections: [], status: "" };
  const before = new Map([first, last, stopped].map(frame => [frame, {
    count: frame.detections.length, status: frame.status, trackingLost: frame.trackingLost,
  }]));
  const batch = { gifId: 1, id: "new", before, stopped: [stopped], added: [] };
  for (const target of [first, last]) {
    const layer = { trackingId: "new" };
    target.detections.push(layer);
    target.status = "edited";
    delete target.trackingLost;
    batch.added.push({ target, layer });
  }
  context.removeSupersededTrackingLayers([{ target: first, layer: old }], batch);
  stopped.trackingLost = "new";
  stopped.status = "pending";
  first.detections.push({ id: "later" });
  const history = [{ gifId: 1, id: "old" }, batch, { gifId: 2, id: "other" }];
  context.undoLastPropagation(history, 1);
  assert.deepEqual(history.map(entry => entry.id), ["old", "other"]);
  assert.deepEqual(first.detections, [old, manual, { id: "later" }]);
  assert.equal(last.detections.length, 0);
  assert.equal(last.trackingLost, "old");
  assert.equal(last.status, "pending");
  assert.equal(stopped.status, "");
  assert.equal(stopped.trackingLost, undefined);
});
