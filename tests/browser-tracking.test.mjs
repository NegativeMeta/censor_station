import test from "node:test";
import assert from "node:assert/strict";
import { applySimilarityToLayer, fitSimilarity } from "../public/modules/tracking.js";

test("fitSimilarity recovers rotation, scale and translation", () => {
  const transform = { a: 0.98, b: 0.12, tx: 14, ty: -7 };
  const points = [[10, 20], [80, 30], [120, 90], [40, 140], [150, 160], [200, 60]];
  const pairs = points.map((source) => ({
    source,
    target: [transform.a * source[0] - transform.b * source[1] + transform.tx,
      transform.b * source[0] + transform.a * source[1] + transform.ty],
  }));
  const fitted = fitSimilarity(pairs);
  assert.ok(fitted);
  assert.ok(Math.abs(fitted.a - transform.a) < 1e-6);
  assert.ok(Math.abs(fitted.b - transform.b) < 1e-6);
  assert.ok(Math.abs(fitted.tx - transform.tx) < 1e-6);
  assert.ok(Math.abs(fitted.ty - transform.ty) < 1e-6);
});

test("applySimilarityToLayer transforms polygon and brush dabs", () => {
  const layer = {
    polygon: [[10, 10], [30, 10], [30, 30], [10, 30]],
    brushEdits: [{ x: 20, y: 20, radius: 10, mode: "paint" }],
    visible: true,
    mode: "pixelate",
  };
  const result = applySimilarityToLayer(layer, { a: 1, b: 0, tx: 5, ty: -3, scale: 1 });
  assert.deepEqual(result.polygon[0], [15, 7]);
  assert.equal(result.brushEdits[0].x, 25);
  assert.equal(result.brushEdits[0].y, 17);
  assert.equal(result.brushEdits[0].radius, 10);
  assert.deepEqual(layer.polygon[0], [10, 10]);
});
