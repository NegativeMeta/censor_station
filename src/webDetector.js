const MODEL_INPUT_SIZE = 1280;
const MASK_SIZE = 320;
const MASK_CHANNELS = 32;
const MASK_CONTEXT_CELLS = 2;
const OUTPUT_ROW_SIZE = 6 + MASK_CHANNELS;
const TILE_TARGET_SIDE = 900;
const TILE_OVERLAP = 0.25;
const MAX_TILES = 9;
const NMS_IOU = 0.55;
const REFINE_THRESHOLD = 0.3;
const MAX_REFINE_REGIONS = 4;
const QUADRANT_OVERLAP = 0.2;
const QUADRANT_MIN_SCORE = 0.15;
// Below this score the segmentation only covers the visible sliver of a hidden
// part, so the whole box gets censored instead of just that sliver.
const MASK_BOX_SCORE = 0.5;
const DEFAULT_MODEL_URL = "https://huggingface.co/negativemeta/censor-station-web-model/resolve/main/nsfw-anime-xl-x1280.onnx";
const CLASS_NAMES = ["anus", "nipple", "penis", "vagina", "female face", "male face", "pubic hair"];

function normalize(value) {
  return String(value || "").trim().toLowerCase().replaceAll("_", "-").replace(/\s+/g, " ");
}

function selectedClassSet(classes) {
  return new Set((classes || []).map(normalize).filter(Boolean));
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function sigmoid(value) {
  return 1 / (1 + Math.exp(-value));
}

function modelPointToImage(x, y, meta) {
  return [
    clamp((x - meta.padX) / meta.scaleX + (meta.offsetX || 0), 0, meta.width),
    clamp((y - meta.padY) / meta.scaleY + (meta.offsetY || 0), 0, meta.height),
  ];
}

/** Split the image into overlapping tiles so small regions get full model resolution. */
export function planTiles(width, height, targetSide = TILE_TARGET_SIDE, overlap = TILE_OVERLAP, maxTiles = MAX_TILES) {
  const count = (size) => Math.max(1, Math.ceil(size / targetSide));
  let columns = count(width);
  let rows = count(height);
  while (columns * rows > maxTiles) {
    if (columns >= rows && columns > 1) columns -= 1;
    else if (rows > 1) rows -= 1;
    else break;
  }
  const tileWidth = width / columns;
  const tileHeight = height / rows;
  const overlapX = tileWidth * overlap;
  const overlapY = tileHeight * overlap;
  const tiles = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = Math.max(0, Math.floor(column * tileWidth - (column ? overlapX / 2 : 0)));
      const y = Math.max(0, Math.floor(row * tileHeight - (row ? overlapY / 2 : 0)));
      const right = Math.min(width, Math.ceil((column + 1) * tileWidth + (column < columns - 1 ? overlapX / 2 : 0)));
      const bottom = Math.min(height, Math.ceil((row + 1) * tileHeight + (row < rows - 1 ? overlapY / 2 : 0)));
      tiles.push({ x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) });
    }
  }
  return tiles;
}

function intersectionArea(first, second) {
  const left = Math.max(first[0], second[0]);
  const top = Math.max(first[1], second[1]);
  const right = Math.min(first[0] + first[2], second[0] + second[2]);
  const bottom = Math.min(first[1] + first[3], second[1] + second[3]);
  return Math.max(0, right - left) * Math.max(0, bottom - top);
}

function intersectionOverUnion(first, second) {
  const intersection = intersectionArea(first, second);
  const union = first[2] * first[3] + second[2] * second[3] - intersection;
  return union > 0 ? intersection / union : 0;
}

function intersectionOverSmaller(first, second) {
  const intersection = intersectionArea(first, second);
  const smaller = Math.min(first[2] * first[3], second[2] * second[3]);
  return smaller > 0 ? intersection / smaller : 0;
}

/** A contained box that is a thin slice of the parent is an artifact, not a new part. */
function isSliverOf(small, large) {
  const widthRatio = small[2] / large[2];
  const heightRatio = small[3] / large[3];
  return Math.min(widthRatio, heightRatio) < 0.55 && Math.max(widthRatio, heightRatio) > 0.8;
}

/** Drop duplicate boxes coming from overlapping tiles, keeping the best score. */
export function nonMaxSuppress(detections, iouThreshold = NMS_IOU) {
  const kept = [];
  for (const detection of [...detections].sort((first, second) => second.score - first.score)) {
    const duplicate = kept.some((other) => {
      if (other.class !== detection.class) return false;
      if (intersectionOverUnion(other.box, detection.box) >= iouThreshold) return true;
      if (intersectionOverSmaller(other.box, detection.box) < 0.8) return false;
      const smaller = other.box[2] * other.box[3] <= detection.box[2] * detection.box[3] ? other.box : detection.box;
      const larger = smaller === other.box ? detection.box : other.box;
      // Containment only means "same object" when both boxes are comparable or the
      // small one is just a slice: a compact small box inside a big one may be a
      // different, partly hidden part.
      return smaller[2] * smaller[3] >= larger[2] * larger[3] * 0.33 || isSliverOf(smaller, larger);
    });
    if (!duplicate) kept.push(detection);
  }
  return kept;
}

function expandBox(box, margin) {
  const growX = Math.max(box[2] * margin, 32);
  const growY = Math.max(box[3] * margin, 32);
  return [box[0] - growX, box[1] - growY, box[2] + growX * 2, box[3] + growY * 2];
}

function boxesOverlap(first, second) {
  return first[0] < second[0] + second[2] && second[0] < first[0] + first[2]
    && first[1] < second[1] + second[3] && second[1] < first[1] + first[3];
}

/** Zoom regions around confident detections, so a nearby half-hidden part is seen bigger. */
export function planRefineRegions(detections, width, height, maxRegions = MAX_REFINE_REGIONS) {
  const groups = [];
  for (const { box } of [...detections].sort((first, second) => second.score - first.score)) {
    const padded = expandBox(box, 0.5);
    const target = groups.find((group) => boxesOverlap(expandBox(group, 0.5), padded));
    if (!target) {
      if (groups.length < maxRegions) groups.push([...box]);
      continue;
    }
    const right = Math.max(target[0] + target[2], box[0] + box[2]);
    const bottom = Math.max(target[1] + target[3], box[1] + box[3]);
    target[0] = Math.min(target[0], box[0]);
    target[1] = Math.min(target[1], box[1]);
    target[2] = right - target[0];
    target[3] = bottom - target[1];
  }
  return groups.map((group) => {
    const [x, y, w, h] = expandBox(group, 0.4);
    const left = Math.max(0, Math.floor(x));
    const top = Math.max(0, Math.floor(y));
    return { x: left, y: top, w: Math.max(1, Math.min(width, Math.ceil(x + w)) - left), h: Math.max(1, Math.min(height, Math.ceil(y + h)) - top) };
  }).filter((region) => region.w * region.h < width * height * 0.8);
}

/** Quadrants with a small overlap, magnified: the last resort for a hidden part. */
export function planQuadrants(width, height, overlap = QUADRANT_OVERLAP) {
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const padX = halfWidth * overlap;
  const padY = halfHeight * overlap;
  const regions = [];
  for (let row = 0; row < 2; row++) {
    for (let column = 0; column < 2; column++) {
      const x = Math.max(0, Math.floor(column * halfWidth - padX));
      const y = Math.max(0, Math.floor(row * halfHeight - padY));
      const right = Math.min(width, Math.ceil((column + 1) * halfWidth + padX));
      const bottom = Math.min(height, Math.ceil((row + 1) * halfHeight + padY));
      regions.push({ x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) });
    }
  }
  return regions;
}

function preprocess(image, region = null, mirror = false) {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const source = region || { x: 0, y: 0, w: width, h: height };
  const scale = Math.min(MODEL_INPUT_SIZE / source.w, MODEL_INPUT_SIZE / source.h);
  const drawWidth = Math.max(1, Math.round(source.w * scale));
  const drawHeight = Math.max(1, Math.round(source.h * scale));
  const padX = (MODEL_INPUT_SIZE - drawWidth) / 2;
  const padY = (MODEL_INPUT_SIZE - drawHeight) / 2;
  const canvas = document.createElement("canvas");
  canvas.width = MODEL_INPUT_SIZE;
  canvas.height = MODEL_INPUT_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "rgb(114, 114, 114)";
  context.fillRect(0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE);
  context.imageSmoothingEnabled = true;
  // Mirroring is a cheap test-time augmentation: some poses only read as a
  // genital when seen flipped, so the zoom pass runs both.
  if (mirror) {
    context.translate(MODEL_INPUT_SIZE, 0);
    context.scale(-1, 1);
  }
  context.drawImage(image, source.x, source.y, source.w, source.h, padX, padY, drawWidth, drawHeight);
  const pixels = context.getImageData(0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE).data;
  const plane = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE;
  const data = new Float32Array(plane * 3);
  for (let index = 0; index < plane; index++) {
    const pixel = index * 4;
    data[index] = pixels[pixel] / 255;
    data[plane + index] = pixels[pixel + 1] / 255;
    data[plane * 2 + index] = pixels[pixel + 2] / 255;
  }
  return {
    data, width, height,
    scale: drawWidth / source.w,
    scaleX: drawWidth / source.w, scaleY: drawHeight / source.h,
    padX, padY, offsetX: source.x, offsetY: source.y,
  };
}

function addSegment(adjacency, first, second) {
  const key = (point) => `${point[0]}:${point[1]}`;
  const firstKey = key(first);
  const secondKey = key(second);
  if (firstKey === secondKey) return;
  if (!adjacency.has(firstKey)) adjacency.set(firstKey, { point: first, neighbors: new Set() });
  if (!adjacency.has(secondKey)) adjacency.set(secondKey, { point: second, neighbors: new Set() });
  adjacency.get(firstKey).neighbors.add(secondKey);
  adjacency.get(secondKey).neighbors.add(firstKey);
}

function marchingSquares(values, width, height, offsetX, offsetY, threshold = 0.5, activeMask = null) {
  const adjacency = new Map();
  const indexAt = (x, y) => y * width + x;
  const valueAt = (x, y) => {
    const index = indexAt(x, y);
    return activeMask && !activeMask[index] ? threshold - 1 : values[index];
  };
  const filled = (x, y) => x >= 0 && y >= 0 && x < width && y < height && valueAt(x, y) >= threshold;
  const crossing = (firstX, firstY, secondX, secondY) => {
    const first = valueAt(firstX, firstY);
    const second = valueAt(secondX, secondY);
    const difference = second - first;
    const amount = Math.abs(difference) < 0.000001 ? 0.5 : clamp((threshold - first) / difference, 0, 1);
    return [offsetX + firstX + (secondX - firstX) * amount, offsetY + firstY + (secondY - firstY) * amount];
  };
  const top = (x, y) => crossing(x, y, x + 1, y);
  const right = (x, y) => crossing(x + 1, y, x + 1, y + 1);
  const bottom = (x, y) => crossing(x, y + 1, x + 1, y + 1);
  const left = (x, y) => crossing(x, y, x, y + 1);
  const cases = {
    1: [[left, top]], 2: [[top, right]], 3: [[left, right]], 4: [[right, bottom]],
    5: [[left, top], [right, bottom]], 6: [[top, bottom]], 7: [[left, bottom]],
    8: [[bottom, left]], 9: [[top, bottom]], 10: [[top, left], [right, bottom]],
    11: [[right, bottom]], 12: [[right, left]], 13: [[top, right]],
    14: [[left, top]],
  };
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const index = (filled(x, y) ? 1 : 0) | (filled(x + 1, y) ? 2 : 0) | (filled(x + 1, y + 1) ? 4 : 0) | (filled(x, y + 1) ? 8 : 0);
      for (const [first, second] of cases[index] || []) addSegment(adjacency, first(x, y), second(x, y));
    }
  }
  return adjacency;
}

function largestContour(adjacency) {
  const used = new Set();
  const paths = [];
  const edgeKey = (first, second) => first < second ? `${first}|${second}` : `${second}|${first}`;
  for (const [startKey, startNode] of adjacency) {
    for (const neighborKey of startNode.neighbors) {
      const firstEdge = edgeKey(startKey, neighborKey);
      if (used.has(firstEdge)) continue;
      const path = [];
      let previous = null;
      let current = startKey;
      while (current) {
        const node = adjacency.get(current);
        if (!node) break;
        path.push(node.point);
        const next = [...node.neighbors].find((candidate) => candidate !== previous && !used.has(edgeKey(current, candidate)));
        if (!next) break;
        used.add(edgeKey(current, next));
        previous = current;
        current = next === startKey ? null : next;
      }
      if (path.length >= 3) paths.push(path);
    }
  }
  return paths.sort((first, second) => second.length - first.length)[0] || [];
}

function simplify(points, maxPoints = 180) {
  if (points.length <= maxPoints) return points;
  const step = points.length / maxPoints;
  return Array.from({ length: maxPoints }, (_, index) => points[Math.floor(index * step)]);
}

function keepLargestMaskComponent(mask, width, height) {
  const visited = new Uint8Array(mask.length);
  let largest = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || visited[start]) continue;
    const component = [];
    const stack = [start];
    visited[start] = 1;
    while (stack.length) {
      const current = stack.pop();
      component.push(current);
      const x = current % width;
      const y = Math.floor(current / width);
      for (let offsetY = -1; offsetY <= 1; offsetY++) {
        for (let offsetX = -1; offsetX <= 1; offsetX++) {
          if (!offsetX && !offsetY) continue;
          const neighborX = x + offsetX;
          const neighborY = y + offsetY;
          if (neighborX < 0 || neighborY < 0 || neighborX >= width || neighborY >= height) continue;
          const neighbor = neighborY * width + neighborX;
          if (mask[neighbor] && !visited[neighbor]) {
            visited[neighbor] = 1;
            stack.push(neighbor);
          }
        }
      }
    }
    if (component.length > largest.length) largest = component;
  }
  const cleaned = new Uint8Array(mask.length);
  largest.forEach((index) => { cleaned[index] = 1; });
  return cleaned;
}

function decodePolygon(proto, coefficients, box, meta, maskThreshold = 0.58) {
  const protoPlane = MASK_SIZE * MASK_SIZE;
  const stride = MODEL_INPUT_SIZE / MASK_SIZE;
  const x1 = clamp(Math.floor(box[0] / stride) - MASK_CONTEXT_CELLS, 0, MASK_SIZE - 1);
  const y1 = clamp(Math.floor(box[1] / stride) - MASK_CONTEXT_CELLS, 0, MASK_SIZE - 1);
  const x2 = clamp(Math.ceil(box[2] / stride) + 1 + MASK_CONTEXT_CELLS, x1 + 1, MASK_SIZE);
  const y2 = clamp(Math.ceil(box[3] / stride) + 1 + MASK_CONTEXT_CELLS, y1 + 1, MASK_SIZE);
  const width = x2 - x1;
  const height = y2 - y1;
  const mask = new Uint8Array(width * height);
  const probabilities = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let value = 0;
      const maskIndex = y * width + x;
      const protoIndex = (y1 + y) * MASK_SIZE + x1 + x;
      for (let channel = 0; channel < MASK_CHANNELS; channel++) value += coefficients[channel] * proto[channel * protoPlane + protoIndex];
      const probability = sigmoid(value);
      probabilities[maskIndex] = probability;
      mask[maskIndex] = probability >= maskThreshold ? 1 : 0;
    }
  }
  const cleanedMask = keepLargestMaskComponent(mask, width, height);
  // La máscara puede tocar el borde del crop y marching squares solo recorre
  // celdas interiores: el contorno quedaría abierto y closePath() lo cerraría
  // con una recta (el corte diagonal). Rodear con una celda vacía garantiza
  // un bucle cerrado siguiendo el borde.
  const paddedWidth = width + 2;
  const paddedHeight = height + 2;
  const paddedProbabilities = new Float32Array(paddedWidth * paddedHeight).fill(maskThreshold - 1);
  const paddedMask = new Uint8Array(paddedWidth * paddedHeight);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      paddedProbabilities[(y + 1) * paddedWidth + x + 1] = probabilities[y * width + x];
      paddedMask[(y + 1) * paddedWidth + x + 1] = cleanedMask[y * width + x];
    }
  }
  const contour = simplify(largestContour(marchingSquares(paddedProbabilities, paddedWidth, paddedHeight, x1 - 1, y1 - 1, maskThreshold, paddedMask)));
  return contour.map(([x, y]) => modelPointToImage(x * stride, y * stride, meta));
}

function rectanglePolygon(box) {
  const [x, y, width, height] = box;
  return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
}

export function mirrorDetections(detections, region) {
  const axis = region.x * 2 + region.w;
  return detections.map((detection) => ({
    ...detection,
    box: [axis - detection.box[0] - detection.box[2], detection.box[1], detection.box[2], detection.box[3]],
    polygon: detection.polygon.map(([x, y]) => [axis - x, y]),
  }));
}

/** Below MASK_BOX_SCORE the segmentation only covers the visible sliver of a hidden
 *  part, so the whole box is censored instead of just that sliver. */
export function resolveMask(score, polygon, box) {
  const useBox = polygon.length < 3 || score < MASK_BOX_SCORE;
  return { polygon: useBox ? rectanglePolygon(box) : polygon, maskFallback: useBox };
}

function decodeDetections(outputs, meta, threshold, classes, maskThreshold = 0.58) {
  const rows = outputs.output0?.data || outputs[0]?.data;
  const proto = outputs.output1?.data || outputs[1]?.data;
  if (!rows || !proto) throw new Error("El modelo ONNX no devolvió las salidas esperadas.");
  const allowed = selectedClassSet(classes);
  const detections = [];
  for (let row = 0; row < rows.length / OUTPUT_ROW_SIZE; row++) {
    const offset = row * OUTPUT_ROW_SIZE;
    const score = Number(rows[offset + 4]);
    if (!Number.isFinite(score) || score < threshold) continue;
    const classId = Math.round(rows[offset + 5]);
    const className = CLASS_NAMES[classId] || `class-${classId}`;
    if (allowed.size && !allowed.has(normalize(className))) continue;
    const rawBox = [rows[offset], rows[offset + 1], rows[offset + 2], rows[offset + 3]];
    const first = modelPointToImage(rawBox[0], rawBox[1], meta);
    const second = modelPointToImage(rawBox[2], rawBox[3], meta);
    const x = Math.min(first[0], second[0]);
    const y = Math.min(first[1], second[1]);
    const right = Math.max(first[0], second[0]);
    const bottom = Math.max(first[1], second[1]);
    const box = [x, y, Math.max(1, right - x), Math.max(1, bottom - y)];
    const coefficients = rows.slice(offset + 6, offset + OUTPUT_ROW_SIZE);
    const polygon = decodePolygon(proto, coefficients, rawBox, meta, maskThreshold);
    const mask = resolveMask(score, polygon, box);
    detections.push({ class: className, score, box, polygon: mask.polygon, maskFallback: mask.maskFallback });
  }
  return detections;
}

/** Highest raw scores before thresholding, mapped back to image coordinates. */
function collectTopScores(outputs, meta, limit = 5) {
  const rows = outputs.output0?.data || outputs[0]?.data;
  if (!rows) return [];
  const entries = [];
  for (let row = 0; row < rows.length / OUTPUT_ROW_SIZE; row++) {
    const offset = row * OUTPUT_ROW_SIZE;
    const score = Number(rows[offset + 4]);
    if (!Number.isFinite(score)) continue;
    const classId = Math.round(rows[offset + 5]);
    const centerX = (rows[offset] + rows[offset + 2]) / 2;
    const centerY = (rows[offset + 1] + rows[offset + 3]) / 2;
    const [x, y] = modelPointToImage(centerX, centerY, meta);
    entries.push({ class: CLASS_NAMES[classId] || `class-${classId}`, score: Number(score.toFixed(4)), x: Math.round(x), y: Math.round(y) });
  }
  return entries.sort((first, second) => second.score - first.score).slice(0, limit);
}

export function createWebDetector() {
  let sessionPromise;
  let runtime = "unavailable";
  const modelUrl = globalThis.CENSOR_STATION_CONFIG?.webModelUrl || import.meta.env.VITE_WEB_MODEL_URL || DEFAULT_MODEL_URL;

  async function loadSession() {
    if (sessionPromise) return sessionPromise;
    sessionPromise = (async () => {
      if (globalThis.navigator?.gpu) {
        try {
          const ort = await import("onnxruntime-web/webgpu");
          const session = await ort.InferenceSession.create(modelUrl, { executionProviders: ["webgpu"], graphOptimizationLevel: "all" });
          runtime = "webgpu";
          return { ort, session };
        } catch (error) {
          console.warn("WebGPU detector unavailable; falling back to WASM.", error);
        }
      }
      const ort = await import("onnxruntime-web/wasm");
      const session = await ort.InferenceSession.create(modelUrl, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
      runtime = "wasm";
      return { ort, session };
    })().catch((error) => {
      sessionPromise = null;
      throw error;
    });
    return sessionPromise;
  }

  async function unloadSession() {
    const pending = sessionPromise;
    sessionPromise = null;
    runtime = "unavailable";
    if (!pending) return;
    try {
      const { session } = await pending;
      await session.release?.();
    } catch {
      // The session never finished loading or was already released.
    }
  }

  return {
    get runtime() { return runtime; },
    get modelUrl() { return modelUrl; },
    isAvailable() { return Boolean(globalThis.navigator?.gpu || globalThis.WebAssembly); },
    isLoaded() { return Boolean(sessionPromise); },
    unload() {
      return unloadSession();
    },
    async detect(image, { threshold = 0.85, classes = [], maskThreshold = 0.58, detailed = false, aggressive = false, diagnostics = false } = {}) {
      const { ort, session } = await loadSession();
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      const regions = detailed ? planTiles(width, height) : [{ x: 0, y: 0, w: width, h: height }];
      const detections = [];
      const topScores = [];
      const runRegion = async (region, regionThreshold, mirror = false) => {
        const meta = preprocess(image, region, mirror);
        const input = new ort.Tensor("float32", meta.data, [1, 3, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE]);
        const outputs = await session.run({ [session.inputNames[0]]: input });
        const found = decodeDetections(outputs, meta, regionThreshold, classes, clamp(maskThreshold, 0.45, 0.9));
        if (diagnostics) topScores.push(...collectTopScores(outputs, meta));
        return mirror ? mirrorDetections(found, region) : found;
      };
      for (const region of regions) detections.push(...await runRegion(region, threshold));
      let merged = nonMaxSuppress(detections);
      let refined = 0;
      let quadrants = 0;
      if (detailed) {
        // Zoom around confident detections: a partly hidden part next to a clear
        // one scores much better when it fills the model input.
        for (const region of planRefineRegions(merged, width, height)) {
          for (const mirror of [false, true]) merged = merged.concat(await runRegion(region, REFINE_THRESHOLD, mirror));
          refined += 1;
        }
        merged = nonMaxSuppress(merged);
      }
      if (aggressive) {
        // Last resort: magnified quadrants, mirrored too. Recovers parts hidden by
        // hair or cloth that the tight zoom misses, at the cost of more noise.
        for (const region of planQuadrants(width, height)) {
          for (const mirror of [false, true]) merged = merged.concat(await runRegion(region, Math.max(threshold, QUADRANT_MIN_SCORE), mirror));
          quadrants += 1;
        }
        merged = nonMaxSuppress(merged);
      }
      return {
        runtime,
        tiles: regions.length,
        refined,
        quadrants,
        detections: merged,
        report: diagnostics ? merged.map((detection) => ({ class: detection.class, score: Number(detection.score.toFixed(3)), points: detection.polygon.length, fallback: Boolean(detection.maskFallback) })) : [],
        topScores: topScores.sort((first, second) => second.score - first.score).slice(0, 8),
      };
    },
  };
}
