import test from "node:test";
import assert from "node:assert/strict";
import { trackFast } from "../public/modules/fastTracking.js";

function frame(...positions) {
  const data = new Uint8ClampedArray(64 * 64 * 4);
  for (const [x, y] of positions) {
    for (let row = y; row < y + 10; row++) {
      data.fill(200, (row * 64 + x) * 4, (row * 64 + x + 10) * 4);
    }
  }
  return { data, width: 64, height: 64, sx: 0.5, sy: 0.5 };
}

const bounds = { x: 40, y: 40, w: 20, h: 20 };
const seed = {
  polygon: [[40, 40], [60, 40], [60, 60], [40, 60]],
  brushEdits: [{ x: 50, y: 50, radius: 10, mode: "add" }, { x: 54, y: 46, radius: 2, mode: "erase" }],
};

test("fast tracking translates the original outline and brush edits in either direction", () => {
  for (const d of [-5, 5]) {
    const result = trackFast(frame([20, 20]), frame([20 + d, 20 - d]), seed, bounds);
    assert.equal(result.tracked, true);
    assert.deepEqual(result.layer.polygon[0], [40 + d * 2, 40 - d * 2]);
    assert.deepEqual(result.layer.brushEdits, seed.brushEdits.map(edit =>
      ({ ...edit, x: edit.x + d * 2, y: edit.y - d * 2 })));
  }
  assert.deepEqual(seed.polygon[0], [40, 40]);
});

test("fast tracking stops on loss, ambiguous matches and featureless patches", () => {
  assert.equal(trackFast(frame([20, 20]), frame(), seed, bounds).tracked, false);
  assert.equal(trackFast(frame([20, 20]), frame([13, 20], [27, 20]), seed, bounds).tracked, false);
  assert.equal(trackFast(frame(), frame(), seed, bounds).tracked, false);
});
