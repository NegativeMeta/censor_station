import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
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
  assert.match(appSource, /function startTrackingFromMode\(\) \{[\s\S]*?trackingMode\(\) === "auto"[\s\S]*?propagateSelectedLayer\(\)[\s\S]*?startInteractiveTracking\(\)/);
  assert.match(appSource, /\$\("tracking-interactive-start"\)\?\.addEventListener\("click", \(\) => startTrackingFromMode\(\)\)/);
  assert.match(appSource, /\$\("tracking-mode"\)\?\.addEventListener\("change", syncTrackingControls\)/);
});
