import test from "node:test";
import assert from "node:assert/strict";
import { mirrorDetections, nonMaxSuppress, planQuadrants, planRefineRegions, planTiles, resolveMask } from "../src/webDetector.js";

test("planTiles splits large images into overlapping tiles", () => {
  const tiles = planTiles(1280, 1280);
  assert.equal(tiles.length, 4);
  for (const tile of tiles) assert.ok(tile.w >= 640 && tile.h >= 640);
  // Neighbouring tiles overlap so an object on a seam is still fully inside one.
  assert.ok(tiles[0].x + tiles[0].w > tiles[1].x);
  assert.ok(tiles[0].y + tiles[0].h > tiles[2].y);
  // Every tile stays inside the image.
  for (const tile of tiles) {
    assert.ok(tile.x >= 0 && tile.y >= 0);
    assert.ok(tile.x + tile.w <= 1280 && tile.y + tile.h <= 1280);
  }
});

test("planTiles keeps a single tile for small images", () => {
  assert.deepEqual(planTiles(320, 240).map((tile) => [tile.x, tile.y, tile.w, tile.h]), [[0, 0, 320, 240]]);
});

test("planTiles caps the tile count", () => {
  assert.ok(planTiles(8000, 8000).length <= 9);
});

test("nonMaxSuppress merges duplicates across tiles and keeps other classes", () => {
  const kept = nonMaxSuppress([
    { class: "vagina", score: 0.9, box: [0, 0, 10, 10] },
    { class: "vagina", score: 0.8, box: [1, 1, 10, 10] },
    { class: "vagina", score: 0.7, box: [200, 200, 10, 10] },
    { class: "anus", score: 0.6, box: [0, 0, 10, 10] },
  ]);
  assert.deepEqual(kept.map((detection) => `${detection.class}:${detection.score}`), ["vagina:0.9", "vagina:0.7", "anus:0.6"]);
});

test("nonMaxSuppress also drops a box contained in a similar-size box", () => {
  const kept = nonMaxSuppress([
    { class: "penis", score: 0.5, box: [0, 0, 100, 100] },
    { class: "penis", score: 0.4, box: [10, 10, 80, 80] },
  ]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].score, 0.5);
});

test("nonMaxSuppress keeps a small distinct part inside a much bigger box", () => {
  const kept = nonMaxSuppress([
    { class: "penis", score: 0.9, box: [0, 0, 200, 200] },
    { class: "penis", score: 0.3, box: [80, 80, 40, 40] },
  ]);
  assert.equal(kept.length, 2);
});

test("mirrorDetections maps a flipped detection back to the original frame", () => {
  const region = { x: 40, y: 100, w: 180, h: 120 };
  const [detection] = mirrorDetections([{ class: "penis", score: 0.3, box: [10, 20, 50, 60], polygon: [[10, 20], [60, 20], [60, 80]] }], region);
  // axis = 2*40 + 180 = 260
  assert.deepEqual(detection.box, [200, 20, 50, 60]);
  assert.deepEqual(detection.polygon, [[250, 20], [200, 20], [200, 80]]);
});

test("planRefineRegions zooms around detections and stays inside the image", () => {
  const regions = planRefineRegions([
    { class: "penis", score: 0.9, box: [480, 460, 100, 80] },
    { class: "vagina", score: 0.5, box: [470, 660, 90, 90] },
  ], 1024, 1024);
  assert.equal(regions.length, 2);
  for (const region of regions) {
    assert.ok(region.x >= 0 && region.y >= 0);
    assert.ok(region.x + region.w <= 1024 && region.y + region.h <= 1024);
    assert.ok(region.w > 100 && region.h > 100);
  }
});

test("planRefineRegions merges nearby detections into one zoom", () => {
  const regions = planRefineRegions([
    { class: "penis", score: 0.9, box: [480, 460, 100, 80] },
    { class: "penis", score: 0.2, box: [510, 500, 90, 70] },
  ], 1024, 1024);
  assert.equal(regions.length, 1);
});

test("planQuadrants returns four overlapping magnified quadrants", () => {
  const regions = planQuadrants(511, 526);
  assert.equal(regions.length, 4);
  for (const region of regions) {
    assert.ok(region.x >= 0 && region.y >= 0);
    assert.ok(region.x + region.w <= 511 && region.y + region.h <= 526);
    // Each quadrant is about half the image, so upscaling it doubles the pixels.
    assert.ok(region.w > 255 && region.h > 263);
  }
  // Neighbours overlap instead of sharing a hard seam.
  assert.ok(regions[0].x + regions[0].w > regions[1].x);
  assert.ok(regions[0].y + regions[0].h > regions[2].y);
});

test("planQuadrants covers the whole frame", () => {
  const regions = planQuadrants(1920, 1080);
  assert.equal(regions[0].x, 0);
  assert.equal(regions[0].y, 0);
  const last = regions[3];
  assert.equal(last.x + last.w, 1920);
  assert.equal(last.y + last.h, 1080);
});

test("nonMaxSuppress merges a thin slice contained in the same object", () => {
  const kept = nonMaxSuppress([
    { class: "penis", score: 0.96, box: [284, 277, 134, 116] },
    { class: "penis", score: 0.62, box: [274, 277, 143, 38] },
  ]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].score, 0.96);
});

test("nonMaxSuppress keeps a compact part beside a thin one", () => {
  const kept = nonMaxSuppress([
    { class: "penis", score: 0.96, box: [284, 277, 134, 116] },
    { class: "penis", score: 0.28, box: [71, 259, 113, 124] },
  ]);
  assert.equal(kept.length, 2);
});

test("nonMaxSuppress merges a sub-box that covers a third of the same object", () => {
  const kept = nonMaxSuppress([
    { class: "penis", score: 0.955, box: [44, 225, 142, 179] },
    { class: "penis", score: 0.906, box: [44, 306, 91, 99] },
  ]);
  assert.equal(kept.length, 1);
});

test("resolveMask censors the whole box when the score is weak", () => {
  // The real case: a penis half hidden by hair scores 0.28 and its segmentation
  // only covers the visible sliver, leaving the rest of the object clear.
  const sliver = [[80, 270], [150, 272], [150, 300], [80, 298]];
  const mask = resolveMask(0.28, sliver, [71, 261, 111, 122]);
  assert.equal(mask.maskFallback, true);
  assert.deepEqual(mask.polygon, [[71, 261], [182, 261], [182, 383], [71, 383]]);
});

test("resolveMask keeps the segmentation when the score is strong", () => {
  const shape = [[288, 279], [400, 300], [410, 380], [290, 392]];
  const mask = resolveMask(0.91, shape, [287, 278, 131, 115]);
  assert.equal(mask.maskFallback, false);
  assert.equal(mask.polygon, shape);
});

test("resolveMask falls back to the box when the polygon is empty", () => {
  const mask = resolveMask(0.93, [], [10, 20, 30, 40]);
  assert.equal(mask.maskFallback, true);
  assert.equal(mask.polygon.length, 4);
});
