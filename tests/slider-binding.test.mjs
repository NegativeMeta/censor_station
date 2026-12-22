import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const settingsSource = readFileSync(new URL("../src/components/SettingsPanel.jsx", import.meta.url), "utf8");
const signalsSource = readFileSync(new URL("../src/signals.js", import.meta.url), "utf8");

// Preact rewrites a range input's value when the rendered value differs from the
// DOM one, so a slider whose value is a constant snaps back on every re-render.
test("every range slider is bound to the signal its input handler updates", () => {
  const sliders = settingsSource.match(/<input[^>]*type="range"[^>]*>/g) || [];
  assert.equal(sliders.length, 8);
  for (const slider of sliders) {
    assert.match(slider, /value=\{/, slider);
    assert.doesNotMatch(slider, /value="\d+"/, slider);
  }
  assert.match(signalsSource, /export const gifTargetValue = signal\(16\)/);
  // The scan-level slider needs a numeric signal so Preact keeps it in sync.
  assert.match(signalsSource, /export const scanLevelValue = signal\(2\)/);
  assert.match(settingsSource, /id="scan-level"[^>]*value=\{sliderNumber\(scanLevelValue, 2\)\}/);
});
