import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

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
    functionBlock("function collectSupersededTrackingLayers", "function normalizeTrackingRange"),
    functionBlock("function normalizeTrackingRange", "async function propagateSelectedLayer"),
  ].join("\n"), context);
  return context;
}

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

test("undo propagation removes generated layers only inside the selected range", () => {
  const context = trackingContext();
  const frames = [
    { frameIndex: 0, detections: [{ id: "seed" }], status: "edited" },
    { frameIndex: 1, detections: [{ id: "tracked-1", trackingId: "b" }], status: "edited" },
    { frameIndex: 2, detections: [{ id: "tracked-2", trackingId: "b" }, { id: "manual-2" }], status: "edited", trackingLost: "b" },
    { frameIndex: 3, detections: [{ id: "tracked-3", trackingId: "b" }], status: "edited" },
  ];
  const removed = context.removePropagatedLayersInRange(frames, { start: 1, end: 2 });
  assert.equal(removed, 2);
  assert.equal(frames[1].detections.length, 0);
  assert.equal(frames[2].detections.map((layer) => layer.id).join(","), "manual-2");
  assert.equal(frames[3].detections.length, 1);
  assert.equal(frames[2].trackingLost, undefined);
});
