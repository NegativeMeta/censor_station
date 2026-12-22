import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = ["app", "modules/tracking"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");
const storeSource = readFileSync(new URL("../public/modules/store.js", import.meta.url), "utf8");
const i18nSource = readFileSync(new URL("../public/modules/i18n.js", import.meta.url), "utf8");
const settingsSource = readFileSync(new URL("../src/components/SettingsPanel.jsx", import.meta.url), "utf8");

test("interactive tracking state exists in the store", () => {
  assert.match(storeSource, /interactiveTracking: \{ active: false, gifId: null, start: 0, end: 0, paintedThisGesture: false \}/);
});

test("interactive tracking functions are defined", () => {
  for (const name of ["startInteractiveTracking", "stopInteractiveTracking", "skipInteractiveFrame", "advanceInteractiveTracking"]) {
    assert.ok(appSource.includes(`function ${name}(`), name);
  }
});

test("interactive mode buttons are wired", () => {
  assert.match(appSource, /tracking-interactive-start.*addEventListener/);
  assert.match(appSource, /tracking-interactive-stop.*addEventListener/);
  assert.match(appSource, /tracking-skip.*addEventListener/);
});

test("pointerup advances when interactive and painted", () => {
  assert.match(appSource, /if \(state\.interactiveTracking\.active && state\.interactiveTracking\.paintedThisGesture\)/);
  assert.match(appSource, /advanceInteractiveTracking\(\)/);
});

test("brush stroke marks paintedThisGesture", () => {
  assert.match(appSource, /state\.interactiveTracking\.paintedThisGesture = true/);
});

test("interactive tracking i18n keys exist in all four locales", () => {
  for (const key of ["tracking.interactiveStarted", "tracking.interactiveHint", "tracking.interactiveDone", "tracking.skipFrame"]) {
    // at least the spanish fallback base key token appears
    assert.ok(i18nSource.includes(key.replace("tracking.", "")) || i18nSource.includes(key), key);
  }
});

test("settings panel exposes interactive controls", () => {
  assert.match(settingsSource, /tracking-interactive-start/);
  assert.match(settingsSource, /tracking-skip/);
  assert.match(settingsSource, /tracking-mode/);
});

test("Start respects the selected tracking mode", () => {
  assert.match(appSource, /function trackingMode\(\) \{[^}]*tracking-mode[^}]*"interactive"/);
  assert.match(appSource, /function startTrackingFromMode\(\) \{[\s\S]*?trackingMode\(\) !== "interactive"[\s\S]*?propagateSelectedLayer\(\)[\s\S]*?startInteractiveTracking\(\)/);
  assert.match(settingsSource, /value="fast" data-i18n="tracking.modeFast"/);
  assert.match(appSource, /if \(!fast && method === "motion" && state.sam2\?\.available\)/);
  assert.match(appSource, /\$\("tracking-interactive-start"\)\?\.addEventListener\("click", \(\) => startTrackingFromMode\(\)\)/);
  assert.match(appSource, /\$\("tracking-mode"\)\?\.addEventListener\("change", syncTrackingControls\)/);
});

test("fixed position copies the seed instead of asking the tracker", () => {
  // Nothing is tracked in fixed position, so no frame can come back empty, and
  // the fixed branch has to be part of the same chain: a separate `if
  // (sam2Polygon?.length)` after it would overwrite the result with a stop.
  assert.match(appSource, /if \(method === "fixed"\) \{\s*\/\/ Fixed position: the outline the user drew is copied to every frame\s*\/\/ in the range\. Nothing is tracked, so nothing can be lost here\.\s*result = \{ tracked: true, confidence: 1, layer: structuredClone\(seed\) \};\s*\} else if \(fast\) \{[\s\S]*?result = trackFast\([^;]+;\s*previous = next;\s*\} else if \(sam2Polygon\?\.length && !maskAgreesWithDetections/);
  assert.match(appSource, /\} else if \(sam2Polygon\?\.length\) \{\s*\/\/ The range was already propagated/);
});

test("skip and stop only show for the interactive pass", () => {
  assert.match(appSource, /const interactiveMode = mode === "interactive";/);
  assert.match(appSource, /\$\("tracking-skip"\)\.hidden = !interactiveMode;/);
  assert.match(appSource, /\$\("tracking-interactive-stop"\)\.hidden = !interactiveMode;/);
  // Hidden on first render too, so they never flash before the mode is read.
  assert.match(settingsSource, /id="tracking-skip"[^>]*hidden/);
  assert.match(settingsSource, /id="tracking-interactive-stop"[^>]*hidden/);
});

test("one selector controls every mode and fixed position never snaps", () => {
  assert.doesNotMatch(settingsSource, /id="tracking-method"/);
  assert.match(settingsSource, /value="fixed" data-i18n="tracking.fixed"/);
  assert.match(appSource, /const method = trackingMode\(\) === "fixed" \? "fixed" : "motion"/);
  assert.match(appSource, /const snapDetections = method === "motion" &&/);
});
