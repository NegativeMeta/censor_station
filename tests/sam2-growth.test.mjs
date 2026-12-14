import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TRACK_LIMITS, promptBox, maskDrifted, seedGrowthExceeded, slowGrowthExceeded, largestBlob, maskOverlap, frameSignature, signatureGap, sceneChanged } from "../src/sam2Web.js";

test("the prompt box never grows past the seed", () => {
  // A mask that swallowed the whole frame must not ask for a bigger subject.
  const box = promptBox({ minX: 0, minY: 0, maxX: 250, maxY: 250 }, 100, 60);
  assert.ok(box.maxX - box.minX <= 100 * TRACK_LIMITS.side + 1e-9);
  assert.ok(box.maxY - box.minY <= 60 * TRACK_LIMITS.side + 1e-9);
});

test("the clamp keeps the box centred on the mask", () => {
  const box = promptBox({ minX: 20, minY: 20, maxX: 220, maxY: 120 }, 50, 50);
  const middle = (box.minX + box.maxX) / 2;
  assert.equal(Math.round(middle), 120);
  assert.equal(Math.round(box.maxX - box.minX), Math.round(50 * TRACK_LIMITS.side));
});

test("a mask within the seed only gets the small margin", () => {
  const box = promptBox({ minX: 10, minY: 10, maxX: 110, maxY: 70 }, 200, 200);
  assert.equal(Math.round(box.maxX - box.minX), 106);
  assert.equal(Math.round(box.maxY - box.minY), 64);
});

test("a mask that jumps past the limit counts as drift", () => {
  assert.equal(maskDrifted(2400, 1000), true);
  assert.equal(maskDrifted(2100, 1000), false);
  // Nothing to compare on the first frame.
  assert.equal(maskDrifted(5000, null), false);
});

test("a mask that loses most of the subject counts as drift", () => {
  assert.equal(maskDrifted(150, 1000), true);
  // A subject that moves closer or further changes area gradually, not at once.
  assert.equal(maskDrifted(400, 1000), false);
});

test("a speck beside the subject is dropped", () => {
  // 10x10 frame: a 3x3 blob and a single stray pixel far from it.
  const mask = new Uint8Array(100);
  for (let y = 2; y < 5; y += 1) for (let x = 2; x < 5; x += 1) mask[y * 10 + x] = 1;
  mask[9 * 10 + 9] = 1;
  const kept = largestBlob(mask, 10, 10);
  assert.equal(kept[9 * 10 + 9], 0);
  assert.equal(kept.reduce((sum, value) => sum + value, 0), 9);
});

test("an empty mask stays empty", () => {
  assert.equal(largestBlob(new Uint8Array(100), 10, 10).reduce((sum, value) => sum + value, 0), 0);
});

test("a flash is spotted before the mask is even computed", () => {
  const dark = frameSignature(new Uint8ClampedArray(8 * 8 * 4).fill(20));
  const bright = frameSignature(new Uint8ClampedArray(8 * 8 * 4).fill(210));
  assert.equal(sceneChanged(signatureGap(dark, dark)), false);
  assert.equal(sceneChanged(signatureGap(dark, bright)), true);
});

test("slow motion does not look like a flash", () => {
  const before = frameSignature(new Uint8ClampedArray(8 * 8 * 4).fill(120));
  const after = frameSignature(new Uint8ClampedArray(8 * 8 * 4).fill(138));
  assert.equal(sceneChanged(signatureGap(before, after)), false);
});

test("the first frame has nothing to compare with", () => {
  assert.equal(signatureGap(null, frameSignature(new Uint8ClampedArray(4))), 0);
});

test("a mask that moves to another part of the frame is caught by its overlap", () => {
  const left = new Uint8Array(100).fill(0);
  const right = new Uint8Array(100).fill(0);
  for (let index = 0; index < 40; index += 1) left[index] = 1;
  for (let index = 60; index < 100; index += 1) right[index] = 1;
  // Same area, no shared pixels: the area check and the score both stay quiet.
  assert.equal(maskOverlap(left, right), 0);
  assert.ok(maskOverlap(left, left) === 1);
});

test("slow drift keeps most of the mask", () => {
  const before = new Uint8Array(100).fill(0);
  const after = new Uint8Array(100).fill(0);
  for (let index = 0; index < 40; index += 1) before[index] = 1;
  for (let index = 5; index < 45; index += 1) after[index] = 1;
  const shared = maskOverlap(before, after);
  assert.ok(shared > 0.85, `overlap ${shared}`);
});

import { centerWithinDetections } from "../public/modules/geometry.js";

const square = (x, y, size) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];

test("a mask that drifted off the detected object is rejected", () => {
  const detections = [{ class: "penis", polygon: square(100, 100, 40), visible: true }];
  // Same frame, mask now sitting on the leg.
  assert.equal(centerWithinDetections(square(300, 320, 40), detections, "penis"), false);
  // Still where the detector saw it.
  assert.equal(centerWithinDetections(square(105, 106, 38), detections, "penis"), true);
});

test("a frame with nothing analysed cannot judge the mask", () => {
  assert.equal(centerWithinDetections(square(0, 0, 10), [], "penis"), true);
  assert.equal(centerWithinDetections(square(0, 0, 10), [{ class: "nipple", polygon: square(500, 500, 20) }], "penis"), true);
});

import { scoreCollapsed } from "../src/sam2Web.js";

test("the confidence drop is measured against the run, not against a constant", () => {
  // Numbers from a real run: healthy frames hold 0.976-0.986, then the flash
  // arrives and the score falls to 0.844 and 0.769.
  const healthy = [0.977, 0.984, 0.985, 0.984, 0.986, 0.985];
  const baseline = healthy.reduce((sum, value) => sum + value, 0) / healthy.length;
  assert.equal(scoreCollapsed(0.984, baseline), false);
  assert.equal(scoreCollapsed(0.844, baseline), true);
  assert.equal(scoreCollapsed(0.769, baseline), true);
  // No history yet: nothing to compare with.
  assert.equal(scoreCollapsed(0.5, 0), false);
});

test("cumulative growth against the original seed is stopped", () => {
  assert.equal(seedGrowthExceeded(1500, 1000), false);
  assert.equal(seedGrowthExceeded(1700, 1000), true);
  // Nothing to compare on the first frame / after a reset.
  assert.equal(seedGrowthExceeded(5000, null), false);
});

test("slow monotonic inflation is caught even when each step is tiny", () => {
  const recentAreas = Array.from({ length: TRACK_LIMITS.slowWindow }, (_, index) => 1000 * (1.02 ** index));
  const next = recentAreas.at(-1) * 1.02;
  // No single step trips the abrupt guard...
  assert.equal(maskDrifted(next, recentAreas.at(-1)), false);
  // ...but the rolling comparison sees the runaway trend.
  assert.equal(slowGrowthExceeded(next, recentAreas), true);
  assert.equal(slowGrowthExceeded(1100, recentAreas), false);
  // Short history cannot judge yet.
  assert.equal(slowGrowthExceeded(5000, [1000, 1100]), false);
});

test("the first tracked frame never compares its area against the conditioning mask", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  assert.match(sam2Source, /let trackedFrames = 0;/);
  assert.match(sam2Source, /const firstTracked = !isCond && trackedFrames === 0;/);
  assert.match(sam2Source, /const drifted = firstTracked \? false : maskDrifted\(area, previousArea\);/);
  assert.match(sam2Source, /if \(!isCond\) trackedFrames \+= 1;/);
});

test("brush seeds anchor on the largest blob and conditioning never sets the area baseline", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  // Scattered dabs must not produce a full-frame box.
  assert.match(sam2Source, /const sparse = paintedCount < boxW \* boxH \* 0\.35;/);
  assert.match(sam2Source, /const huge = boxW > width \* 0\.55 \|\| boxH > height \* 0\.55;/);
  assert.match(sam2Source, /if \(sparse && huge\) \{/);
  // Area baseline and drift are tracked-frame only.
  assert.match(sam2Source, /if \(!seedArea && area && !isCond\) \{/);
  assert.match(sam2Source, /if \(!isCond && \(drifted \|\| seedGrowthExceeded\(area, seedArea\)/);
});

test("conditioning score never poisons the tracked window (repaint second run)", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  assert.match(sam2Source, /const isFirstTracked = !isCond && !guard\.area;/);
  assert.match(sam2Source, /if \(!isCond && recentScores\.length >= 4\)/);
  assert.match(sam2Source, /const belowFloor = !isFirstTracked && confident < TRACK_LIMITS\.confidence;/);
  assert.match(sam2Source, /if \(!isCond\) \{\s*recentScores\.push\(confident\);/);
});

test("a second run also resets when it arrives with seedPolygon only", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  assert.match(sam2Source, /const freshRun = Boolean\(body\.seedMask\) \|\| Boolean\(body\.seedPolygon\);/);
  assert.match(sam2Source, /const isCond = freshRun && index === 0;/);
});

test("edge tightening: logit threshold and inner contour are pinned", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  assert.match(sam2Source, /logit: 0\.35/);
  assert.match(sam2Source, /logits\[offset \+ index\] > TRACK_LIMITS\.logit/);
  assert.match(sam2Source, /const inner = new Uint8Array\(SIZE \* SIZE\);/);
  assert.match(sam2Source, /traceContour\(inner, SIZE, SIZE\)/);
});

test("bestLowMask clamps the score index to the masks actually returned", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  assert.match(sam2Source, /Math\.floor\(logits\.length \/ \(MASK_SIZE \* MASK_SIZE\)\)/);
  assert.match(sam2Source, /Math\.min\(scores\.length, available\)/);
  assert.match(sam2Source, /const clamped = Math\.min\(best, available - 1\);/);
});

test("tensor reads go through tensorData, never raw .data on session outputs", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  assert.match(sam2Source, /async function tensorData\(tensor\)/);
  assert.match(sam2Source, /await tensorData\(vis\.feats2\)/);
  assert.match(sam2Source, /await tensorData\(dec\.pred_masks\)/);
  assert.match(sam2Source, /await tensorData\(mem\.memory_tokens\)/);
  assert.match(sam2Source, /await tensorData\(res\.conditioned_features\)/);
  assert.doesNotMatch(sam2Source, /(?:vis|dec|mem|res)\.[a-zA-Z_]+\.data(?!\s*=)/);
});

test("conditioning happens once per run, never at chunk boundaries", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  assert.match(sam2Source, /const freshRun = Boolean\(body\.seedMask\) \|\| Boolean\(body\.seedPolygon\);/);
  assert.match(sam2Source, /const isCond = freshRun && index === 0;/);
  assert.doesNotMatch(sam2Source, /const isCond = index === 0;/);
  // Later chunks re-decode the carry frame by memory, not by box.
  assert.match(sam2Source, /runFrame\(rt, image, indices\[index\], isCond \? \{ box, reverse \} : \{ reverse \}\)/);
});

test("the original seed reference persists across chunks and the upscale does not dilate", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(sam2Source, /if \(!guard\.seedSize\) \{[\s\S]*?guard\.seedSize = \{/);
  assert.match(sam2Source, /if \(!guard\.seedSize\)/);
  assert.match(sam2Source, /seedGrowthExceeded\(area, seedArea\)/);
  assert.match(sam2Source, /slowGrowthExceeded\(area, recentAreas\)/);
  assert.match(sam2Source, /largeContext\.imageSmoothingEnabled = false;/);
  assert.doesNotMatch(sam2Source, /largeContext\.imageSmoothingEnabled = true;/);
  assert.match(appSource, /const seedLayer = \{ \.\.\.layer, padding: 0 \};/);
  assert.match(appSource, /createMaskCanvas\(seedLayer, meta\.width, meta\.height, meta\.scale\)/);
});
