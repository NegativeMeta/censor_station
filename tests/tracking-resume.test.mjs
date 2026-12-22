import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickResumeFrame } from "../public/modules/resume.js";
import { setLanguage, t } from "../public/modules/i18n.js";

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

test("the controller uses the decision and keeps the stop reason out of the notice", () => {
  const appSource = ["app", "modules/tracking"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");
  const i18nSource = readFileSync(new URL("../public/modules/i18n.js", import.meta.url), "utf8");
  assert.match(appSource, /import \{ pickResumeFrame \} from "\.\/resume\.js";/);
  assert.match(appSource, /const resume = fast \? first : await trackingResumeFrame\(/);
  assert.match(appSource, /const pick = pickResumeFrame\(\{ index, length: family\.length, before, here, after, sameScene: sam2\.sameScene \}\);/);
  // One sentence for the user; the guard that fired only goes to the console.
  assert.doesNotMatch(appSource, /sam2Notes/);
  assert.doesNotMatch(appSource, /batch\.sam2Stop/);
  assert.match(appSource, /const sam2Note = batch\.sam2Error \?/);
  assert.match(appSource, /console\.info\("\[CensorStation\] tracking stop:"/);
  assert.match(appSource, /const skipFlow = Boolean\(batch\.sam2Error \|\| \(sam2Stop && !sam2Layers\)\);/);
  // No user-facing copy may carry a raw reason code again.
  assert.doesNotMatch(i18nSource, /\{reason\}/);
  assert.doesNotMatch(i18nSource, /the mask jumped to the whole body|the scene changed \(a flash/);
});

test("the stop summary is one short sentence in every language", () => {
  for (const language of ["en", "es", "ja", "zh"]) {
    setLanguage(language);
    const text = t("tracking.renew", { count: 50, frame: 52 });
    assert.doesNotMatch(text, /[{}]/, `${language} left a placeholder: ${text}`);
    assert.match(text, /50/, `${language} lost the count: ${text}`);
    assert.match(text, /52/, `${language} lost the frame: ${text}`);
    assert.ok(text.length < 160, `${language} is too long: ${text}`);
    // The guard that fired is diagnosis, not copy.
    assert.doesNotMatch(text, /scene changed|máscara saltó|whole body|cuerpo entero|flash/i, `${language}: ${text}`);
  }
  setLanguage("en");
  assert.equal(t("tracking.renew", { count: 50, frame: 52 }), "Added 50 layers. Tracking stopped at frame 52 — repaint the area there and press start whenever you like.");
  setLanguage("es");
  assert.equal(t("tracking.renew", { count: 50, frame: 52 }), "50 capas añadidas. El seguimiento se detuvo en el frame 52; repinta la zona y dale a Iniciar cuando quieras.");
});

test("the engine exposes the frame fingerprint the decision needs", () => {
  const sam2Source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
  assert.match(sam2Source, /signature: \(image\) => frameSignature\(framePixels\(image, 32, 32\)\)/);
  assert.match(sam2Source, /sameScene: \(a, b\) => !sceneChanged\(signatureGap\(a, b\)\)/);
});
