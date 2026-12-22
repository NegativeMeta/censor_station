import test from "node:test";
import assert from "node:assert/strict";
import { trackingPlan } from "../public/modules/trackingPlan.js";
import { snapLayerToDetections } from "../src/trackingSnap.js";

test("keyframes restart only their own layer in both directions", () => {
  const frames = Array.from({ length: 9 }, (_, frameIndex) => ({ frameIndex, detections: [] }));
  const sources = [{ trackKey: "a" }, { trackKey: "b" }];
  for (const i of [2, 6]) {
    frames[i].detections.push({ trackKey: "a", trackingId: "previous", keyframe: true });
  }
  const paths = [frames.slice(5), frames.slice(0, 4).reverse()];
  const plan = trackingPlan(frames[4], sources, paths);
  assert.deepEqual(plan.map(({ item, source, targets }) =>
    [item.frameIndex, source.trackKey, targets.map(frame => frame.frameIndex)]), [
    [4, "a", [5]], [6, "a", [7, 8]], [4, "a", [3]], [2, "a", [1, 0]],
    [4, "b", [5, 6, 7, 8]], [4, "b", [3, 2, 1, 0]],
  ]);
});

test("a backward pass does not overwrite the original hand-painted seed", () => {
  const source = { trackKey: "a", trackingId: "old" };
  const original = { trackKey: "a", source: "manual" };
  const frames = [{ detections: [original] }, { detections: [] }];
  const [pass] = trackingPlan({}, [source], [frames]);
  assert.equal(pass.item, frames[0]);
  assert.equal(pass.source, original);
  assert.deepEqual(pass.targets, [frames[1]]);
});

test("an already propagated layer cannot attract the next track", () => {
  const box = { source: "auto", polygon: [[0, 0], [32, 0], [32, 32], [0, 32]] };
  assert.equal(snapLayerToDetections(box, { detections: [{ ...box, trackingId: "other" }] }), null);
});
