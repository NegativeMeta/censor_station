import test from "node:test";
import assert from "node:assert/strict";
import {
  DRIFT_AREA_MAX,
  DRIFT_REACH,
  planDriftCorrection,
  polygonArea,
  polygonCentroid,
  shiftPolygon,
} from "../public/modules/tracking-drift.js";

const square = (x, y, size) => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
];

test("polygonArea measures the drawn area", () => {
  assert.equal(polygonArea(square(10, 20, 100)), 10000);
  assert.equal(polygonArea([]), 0);
  assert.equal(polygonArea([[0, 0], [1, 1]]), 0);
});

test("polygonCentroid is the middle of the outline", () => {
  assert.deepEqual(polygonCentroid(square(0, 0, 10)), { x: 5, y: 5 });
});

test("a small offset over a similar outline is corrected", () => {
  const tracked = square(100, 100, 200);
  const detection = square(112, 94, 200);
  const plan = planDriftCorrection(detection, tracked);
  assert.ok(plan, "expected a plan");
  assert.equal(Math.round(plan.dx), 12);
  assert.equal(Math.round(plan.dy), -6);
  assert.ok(Math.abs(plan.scale - 1) < 1e-9);
});

test("a detection that jumps to another region is refused", () => {
  const tracked = square(1000, 900, 400);
  const detection = square(2300, 1500, 400);
  assert.equal(planDriftCorrection(detection, tracked), null);
});

test("a detection of a very different size is refused", () => {
  const tracked = square(0, 0, 200);
  assert.equal(planDriftCorrection(square(0, 0, 400), tracked), null);
  assert.equal(planDriftCorrection(square(0, 0, 100), tracked), null);
  assert.ok(planDriftCorrection(square(0, 0, 180), tracked), "10% smaller is still a reference");
});

test("the reach grows with the subject", () => {
  const small = square(0, 0, 100);
  const large = square(0, 0, 1000);
  const offset = Math.round(DRIFT_REACH * 550);
  assert.equal(planDriftCorrection(square(offset, 0, 100), small), null);
  assert.ok(planDriftCorrection(square(offset, 0, 1000), large));
});

test("shiftPolygon applies none, half and all of the correction", () => {
  const polygon = square(100, 100, 200);
  const plan = { dx: 40, dy: 20, scale: 1.5, distance: 44, ratio: 2.25 };
  assert.deepEqual(shiftPolygon(polygon, plan, 0), polygon);
  const half = shiftPolygon(polygon, plan, 0.5);
  assert.equal(polygonCentroid(half).x, 220);
  assert.equal(polygonCentroid(half).y, 210);
  assert.ok(Math.abs(polygonArea(half) / polygonArea(polygon) - 1.5625) < 1e-6);
  const full = shiftPolygon(polygon, plan, 1);
  assert.equal(polygonCentroid(full).x, 240);
  assert.equal(polygonArea(full) / polygonArea(polygon), 2.25);
});

test("shiftPolygon clamps the fraction and tolerates a missing plan", () => {
  const polygon = square(0, 0, 10);
  assert.deepEqual(shiftPolygon(polygon, { dx: 10, dy: 0, scale: 1 }, 4), shiftPolygon(polygon, { dx: 10, dy: 0, scale: 1 }, 1));
  assert.equal(shiftPolygon(polygon, null, 0.5), polygon);
  assert.equal(shiftPolygon([], { dx: 1, dy: 1, scale: 1 }, 1).length, 0);
});
