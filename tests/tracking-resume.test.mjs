import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickResumeFrame } from "../public/modules/resume.js";

// Signatures are just labels here: sameScene says whether two frames belong to
// the same scene, which is what the engine decides with its 32x32 fingerprint.
const sameScene = (a, b) => a === b;
const pick = (labels) => pickResumeFrame({
  index: labels.index,
  length: labels.length,
  before: labels.before,
  here: labels.here,
  after: labels.after,
  sameScene,
});

test("a one-frame flash is skipped: the run restarts on the clean frame after it", () => {
  // Frame 2 is an exposure spike: 1 and 3 still show the same scene.
  assert.equal(pick({ index: 2, length: 6, before: "A", here: "FLASH", after: "A" }), 3);
});

test("a cut keeps its frame: that frame is the first of the new scene", () => {
  assert.equal(pick({ index: 2, length: 6, before: "A", here: "B", after: "B" }), 2);
});

test("a frame with no flash stays where it broke", () => {
  // The change happened one frame earlier, so this frame is already clean.
  assert.equal(pick({ index: 3, length: 6, before: "FLASH", here: "A", after: "A" }), 3);
});

test("the ends of the clip have no neighbours to compare", () => {
  assert.equal(pick({ index: 0, length: 6, before: "A", here: "A", after: "A" }), 0);
  assert.equal(pick({ index: 5, length: 6, before: "A", here: "A", after: "A" }), 5);
  assert.equal(pick({ index: 7, length: 6, before: "A", here: "A", after: "A" }), 7);
});

test("a missing signature never moves the user somewhere else", () => {
  assert.equal(pick({ index: 2, length: 6, before: null, here: "FLASH", after: "A" }), 2);
  assert.equal(pick({ index: 2, length: 6, before: "A", here: "FLASH", after: null }), 2);
});

test("the controller uses the decision and keeps the engine's stop reason", () => {
  const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(appSource, /import \{ pickResumeFrame \} from "\.\/modules\/resume\.js";/);
  assert.match(appSource, /const resume = await trackingResumeFrame\(/);
  assert.match(appSource, /const pick = pickResumeFrame\(\{ index, length: family\.length, before, here, after, sameScene: sam2\.sameScene \}\);/);
  // The summary explains a stop instead of saying only "returned no layers".
  assert.match(appSource, /if \(sam2Stop\) batch\.sam2Stop = sam2StopText\(sam2Stop\);/);
  assert.match(appSource, /if \(batch\.sam2Stop\) sam2Notes\.push\(batch\.sam2Stop\);/);
  assert.match(appSource, /const skipFlow = Boolean\(batch\.sam2Error \|\| \(batch\.sam2Stop && !sam2Layers\)\);/);
});

test("the engine exposes the frame fingerprint the decision needs", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  assert.match(sam2Source, /signature: \(image\) => frameSignature\(framePixels\(image, 32, 32\)\)/);
  assert.match(sam2Source, /sameScene: \(a, b\) => !sceneChanged\(signatureGap\(a, b\)\)/);
});
