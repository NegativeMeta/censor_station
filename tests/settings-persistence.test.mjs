import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  normalizeSettings,
  saveSettings,
} from "../public/modules/settings.js";

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

test("settings use defaults when storage is empty or malformed", () => {
  assert.deepEqual(loadSettings(memoryStorage()).defaultMode, DEFAULT_SETTINGS.defaultMode);
  const malformed = memoryStorage({ [SETTINGS_STORAGE_KEY]: "{not json" });
  assert.equal(loadSettings(malformed).brushSize, DEFAULT_SETTINGS.brushSize);
});

test("settings round-trip through the versioned storage key", () => {
  const storage = memoryStorage();
  const saved = saveSettings({
    defaultMode: "blur",
    brushSize: 55,
    threshold: 70,
    global: { enabled: true, mode: "lines", lineCount: 9 },
    tracking: { direction: "forward", method: "fixed", snap: false },
    optimizer: { format: "webp", quality: 80, lossless: false },
    classes: { nipple: true },
  }, storage);
  assert.equal(saved.defaultMode, "blur");
  const loaded = loadSettings(storage);
  assert.equal(loaded.defaultMode, "blur");
  assert.equal(loaded.brushSize, 55);
  assert.equal(loaded.threshold, 70);
  assert.equal(loaded.global.enabled, true);
  assert.equal(loaded.global.lineCount, 9);
  assert.equal(loaded.tracking.direction, "forward");
  assert.equal(loaded.tracking.mode, "fixed");
  assert.equal(loaded.tracking.snap, false);
  assert.equal(loaded.optimizer.format, "webp");
  assert.equal(loaded.classes.nipple, true);
  assert.match(storage.getItem(SETTINGS_STORAGE_KEY), /"version":1/);
});

test("per-censor-type adjustments round-trip and are normalized", () => {
  const storage = memoryStorage();
  saveSettings({
    defaultMode: "blur",
    styles: {
      pixelate: { pixelFrequency: 42, pixelShape: "circle", padding: 14 },
      blur: { blurRadius: 25, blurPasses: 3 },
      lines: { lineCount: 9, lineAngle: 30 },
      "glow-white": { glowRadius: 35, glowStrength: 60 },
    },
  }, storage);
  const loaded = loadSettings(storage);
  assert.equal(loaded.styles.pixelate.pixelFrequency, 42);
  assert.equal(loaded.styles.pixelate.pixelShape, "circle");
  assert.equal(loaded.styles.pixelate.padding, 14);
  assert.equal(loaded.styles.blur.blurRadius, 25);
  assert.equal(loaded.styles.blur.blurPasses, 3);
  assert.equal(loaded.styles.lines.lineCount, 9);
  assert.equal(loaded.styles.lines.lineAngle, 30);
  assert.equal(loaded.styles["glow-white"].glowRadius, 35);
  const fallback = normalizeSettings({ styles: { pixelate: { pixelShape: "blob", pixelFrequency: 999 } } });
  assert.equal(fallback.styles.pixelate.pixelShape, "square");
  assert.equal(fallback.styles.pixelate.pixelFrequency, 100);
  assert.equal(fallback.styles.blur.blurRadius, DEFAULT_SETTINGS.styles.blur.blurRadius);
});

test("invalid values are normalized instead of corrupting the controls", () => {
  const settings = normalizeSettings({
    defaultMode: "not-a-mode",
    brushSize: 999,
    threshold: "bad",
    global: { mode: "nope", blurPasses: 99, pixelShape: "blob" },
    tracking: { direction: "sideways", method: "magic" },
    optimizer: { format: "gif", quality: 1 },
  });
  assert.equal(settings.defaultMode, "pixelate");
  assert.equal(settings.brushSize, 120);
  assert.equal(settings.threshold, DEFAULT_SETTINGS.threshold);
  assert.equal(settings.global.mode, "pixelate");
  assert.equal(settings.global.blurPasses, 4);
  assert.equal(settings.global.pixelShape, "square");
  assert.equal(settings.tracking.direction, "both");
  assert.equal(settings.tracking.mode, "auto");
  assert.equal(settings.optimizer.format, "original");
  assert.equal(settings.optimizer.quality, 70);
});
