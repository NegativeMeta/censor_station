// Small, versioned settings slice. Files, layers and playback stay in memory;
// only user preferences and censor defaults survive a reload.
export const SETTINGS_STORAGE_KEY = "censor-station:settings:v1";
export const SETTINGS_VERSION = 1;

const MODES = ["pixelate", "blur", "lines", "black", "glow-white", "white"];
const PIXEL_SHAPES = ["square", "circle", "diamond"];
const TRACKING_DIRECTIONS = ["both", "forward", "backward"];
const TRACKING_MODES = ["auto", "fast", "interactive", "fixed"];
const OPTIMIZER_FORMATS = ["original", "webp", "jpeg", "png"];
const CLASS_VALUES = ["vagina", "penis", "anus", "nipple", "pubic hair", "female face", "male face"];

export const DEFAULT_STYLE_SETTINGS = Object.freeze({
  pixelate: Object.freeze({ padding: 8, pixelFrequency: 100, pixelShape: "square", pixelIrregularity: 0 }),
  blur: Object.freeze({ padding: 8, blurRadius: 10, blurPasses: 1 }),
  lines: Object.freeze({ padding: 8, lineCount: 6, lineThickness: 8, lineAngle: -10 }),
  "glow-white": Object.freeze({ padding: 8, glowRadius: 20, glowStrength: 100 }),
});

export const DEFAULT_SETTINGS = Object.freeze({
  version: SETTINGS_VERSION,
  defaultMode: "pixelate",
  styles: DEFAULT_STYLE_SETTINGS,
  global: {
    enabled: false,
    mode: "pixelate",
    padding: 8,
    pixelFrequency: 100,
    pixelShape: "square",
    pixelIrregularity: 0,
    blurRadius: 10,
    blurPasses: 1,
    lineCount: 6,
    lineThickness: 8,
    lineAngle: -10,
    glowRadius: 20,
    glowStrength: 100,
  },
  globalMaskPadding: 0,
  brushSize: 24,
  padding: 8,
  threshold: 25,
  maskThreshold: 90,
  maskInset: 1,
  gifTargetSize: 16,
  scanLevel: 2,
  classes: {
    vagina: true,
    penis: true,
    anus: true,
    nipple: false,
    "pubic hair": false,
    "female face": false,
    "male face": false,
  },
  tracking: { direction: "both", mode: "auto", snap: true },
  optimizer: { format: "original", quality: 92, lossless: false },
});

const asNumber = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
};

const asChoice = (value, choices, fallback) => choices.includes(value) ? value : fallback;

function normalizeGlobal(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const defaults = DEFAULT_SETTINGS.global;
  return {
    enabled: Boolean(source.enabled),
    mode: asChoice(source.mode, MODES, defaults.mode),
    padding: asNumber(source.padding, 0, 60, defaults.padding),
    pixelFrequency: asNumber(source.pixelFrequency, 0, 100, defaults.pixelFrequency),
    pixelShape: asChoice(source.pixelShape, PIXEL_SHAPES, defaults.pixelShape),
    pixelIrregularity: asNumber(source.pixelIrregularity, 0, 100, defaults.pixelIrregularity),
    blurRadius: asNumber(source.blurRadius, 1, 60, defaults.blurRadius),
    blurPasses: asNumber(source.blurPasses, 1, 4, defaults.blurPasses),
    lineCount: asNumber(source.lineCount, 1, 24, defaults.lineCount),
    lineThickness: asNumber(source.lineThickness, 1, 40, defaults.lineThickness),
    lineAngle: asNumber(source.lineAngle, -90, 90, defaults.lineAngle),
    glowRadius: asNumber(source.glowRadius, 1, 60, defaults.glowRadius),
    glowStrength: asNumber(source.glowStrength, 0, 100, defaults.glowStrength),
  };
}

function normalizeStyleProfile(raw = {}, defaults) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    padding: asNumber(source.padding, 0, 60, defaults.padding),
    ...(("pixelFrequency" in defaults) ? { pixelFrequency: asNumber(source.pixelFrequency, 0, 100, defaults.pixelFrequency) } : {}),
    ...(("pixelShape" in defaults) ? { pixelShape: asChoice(source.pixelShape, PIXEL_SHAPES, defaults.pixelShape) } : {}),
    ...(("pixelIrregularity" in defaults) ? { pixelIrregularity: asNumber(source.pixelIrregularity, 0, 100, defaults.pixelIrregularity) } : {}),
    ...(("blurRadius" in defaults) ? { blurRadius: asNumber(source.blurRadius, 1, 60, defaults.blurRadius) } : {}),
    ...(("blurPasses" in defaults) ? { blurPasses: asNumber(source.blurPasses, 1, 4, defaults.blurPasses) } : {}),
    ...(("lineCount" in defaults) ? { lineCount: asNumber(source.lineCount, 1, 24, defaults.lineCount) } : {}),
    ...(("lineThickness" in defaults) ? { lineThickness: asNumber(source.lineThickness, 1, 40, defaults.lineThickness) } : {}),
    ...(("lineAngle" in defaults) ? { lineAngle: asNumber(source.lineAngle, -90, 90, defaults.lineAngle) } : {}),
    ...(("glowRadius" in defaults) ? { glowRadius: asNumber(source.glowRadius, 1, 60, defaults.glowRadius) } : {}),
    ...(("glowStrength" in defaults) ? { glowStrength: asNumber(source.glowStrength, 0, 100, defaults.glowStrength) } : {}),
  };
}

function normalizeStyles(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  return Object.fromEntries(Object.entries(DEFAULT_STYLE_SETTINGS).map(([mode, defaults]) => [
    mode,
    normalizeStyleProfile(source[mode], defaults),
  ]));
}

export function normalizeSettings(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const classes = source.classes && typeof source.classes === "object" ? source.classes : {};
  const tracking = source.tracking && typeof source.tracking === "object" ? source.tracking : {};
  const optimizer = source.optimizer && typeof source.optimizer === "object" ? source.optimizer : {};
  return {
    version: SETTINGS_VERSION,
    defaultMode: asChoice(source.defaultMode, MODES, DEFAULT_SETTINGS.defaultMode),
    styles: normalizeStyles(source.styles),
    global: normalizeGlobal(source.global),
    brushSize: asNumber(source.brushSize, 4, 120, DEFAULT_SETTINGS.brushSize),
    globalMaskPadding: asNumber(source.globalMaskPadding, 0, 60, DEFAULT_SETTINGS.globalMaskPadding),
    padding: asNumber(source.padding, 0, 60, DEFAULT_SETTINGS.padding),
    threshold: asNumber(source.threshold, 10, 90, DEFAULT_SETTINGS.threshold),
    maskThreshold: asNumber(source.maskThreshold, 45, 90, DEFAULT_SETTINGS.maskThreshold),
    maskInset: asNumber(source.maskInset, 0, 4, DEFAULT_SETTINGS.maskInset),
    gifTargetSize: asNumber(source.gifTargetSize, 0, 100, DEFAULT_SETTINGS.gifTargetSize),
    scanLevel: asNumber(source.scanLevel, 1, 3, source.detailedDetection ? 2 : DEFAULT_SETTINGS.scanLevel),
    classes: Object.fromEntries(CLASS_VALUES.map((value) => [
      value,
      typeof classes[value] === "boolean" ? classes[value] : DEFAULT_SETTINGS.classes[value],
    ])),
    tracking: {
      direction: asChoice(tracking.direction, TRACKING_DIRECTIONS, DEFAULT_SETTINGS.tracking.direction),
      mode: asChoice(tracking.mode, TRACKING_MODES, tracking.method === "fixed" ? "fixed" : DEFAULT_SETTINGS.tracking.mode),
      snap: typeof tracking.snap === "boolean" ? tracking.snap : DEFAULT_SETTINGS.tracking.snap,
    },
    optimizer: {
      format: asChoice(optimizer.format, OPTIMIZER_FORMATS, DEFAULT_SETTINGS.optimizer.format),
      quality: asNumber(optimizer.quality, 70, 100, DEFAULT_SETTINGS.optimizer.quality),
      lossless: typeof optimizer.lossless === "boolean" ? optimizer.lossless : DEFAULT_SETTINGS.optimizer.lossless,
    },
  };
}

export function loadSettings(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return normalizeSettings();
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== SETTINGS_VERSION) return normalizeSettings(parsed);
    return normalizeSettings(parsed);
  } catch {
    return normalizeSettings();
  }
}

export function saveSettings(settings, storage = globalThis.localStorage) {
  const normalized = normalizeSettings(settings);
  try {
    storage?.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Storage can be unavailable in private mode; keep the in-memory settings.
  }
  return normalized;
}
