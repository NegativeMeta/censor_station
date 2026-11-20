import test from "node:test";
import assert from "node:assert/strict";
import { createStore, state } from "../public/modules/store.js";
import { clamp, polygonBounds, renderPolygon } from "../public/modules/geometry.js";
import { advancedValue, pixelBlockSize } from "../public/modules/effects.js";

test("the store owns the shared application state", () => {
  assert.equal(Array.isArray(state.files), true);
  assert.equal(state.current, -1);
  assert.equal(state.global.mode, "pixelate");
  assert.equal(state.playback.active, false);
});

test("store updates notify subscribers and replace preserves the state object", () => {
  const store = createStore({ count: 0, nested: { on: false } });
  const original = store.state;
  const seen = [];
  const off = store.subscribe((next, reason) => seen.push([next.count, reason]));
  store.update((next) => { next.count += 1; });
  store.update((next) => { next.nested.on = true; }, "nested");
  assert.deepEqual(seen, [[1, "update"], [1, "nested"]]);
  off();
  store.replace({ count: 9, nested: { on: false } }, "reset");
  assert.equal(store.state.count, 9);
  assert.equal(store.state, original);
  assert.deepEqual(seen, [[1, "update"], [1, "nested"]]);
});

test("geometry helpers remain pure and match the legacy behavior", () => {
  assert.equal(clamp(12, 0, 10), 10);
  assert.deepEqual(polygonBounds([[10, 10], [70, 10], [70, 70], [10, 70]]), { x: 10, y: 10, w: 60, h: 60 });
  assert.deepEqual(renderPolygon({ polygon: [[1, 2], [3, 4]] }), [[1, 2], [3, 4]]);
  assert.equal(polygonBounds([]), null);
});

test("advanced values fall back only for non-finite input", () => {
  assert.equal(advancedValue({ pixelFrequency: 80 }, "pixelFrequency", 100), 80);
  assert.equal(advancedValue({}, "pixelFrequency", 100), 100);
  assert.equal(advancedValue({ pixelFrequency: "bad" }, "pixelFrequency", 100), 100);
  assert.equal(pixelBlockSize({ pixelFrequency: 100 }, 1), 13);
});
