/**
 * SAM 2.1 tiny VIDEO predictor in the browser, on ONNX Runtime Web.
 *
 * Export: jax-image-tools/sam21-tiny-video-onnx (fp32, 1024², pinned commit
 * 3cb090d9d0b4c897281fdcac7765c0f3a888c49f), four graphs: vision_encoder,
 * mask_decoder, memory_attention, memory_encoder. The memory bank lives in
 * JS (cond memories + recent tracked memories + object pointers), mirroring
 * Transformers' _prepare_memory_conditioned_features. Frame 0 of a run
 * conditions the bank with the seed box (labels 2/3); every later frame is
 * tracked by memory attention with a single padding point (label -1). No
 * per-frame box prompt feeds back into the next frame anymore.
 *
 * Public contract is unchanged for the controller:
 *   propagate(body, shots) -> { polygons, msPerFrame, stoppedAt }
 *   status() -> { trace, state, device, error, note, stoppedAt, lastFrame }
 *   diagnose({ image, box, width, height }) -> one conditioning-frame preview
 *   unload() -> releases every session
 */

import {
  SIZE, LOW, TOKENS, HIDDEN, MEM, MEAN, STD,
  parseParams, roundBf16, fixVisionShape, toSeq, toNchw, withoutMemory,
  planMemoryBank, assembleSpatial, assemblePointers,
} from "./sam2VideoMath.js";
// The params bin is fetched by URL (not imported) so this module stays
// importable in Node unit tests; Vite copies it to dist/assets verbatim.
const paramsUrl = `${import.meta.env?.BASE_URL || "/"}assets/sam2-params.bin`;

const MODEL_ROOT = "https://huggingface.co/jax-image-tools/sam21-tiny-video-onnx/resolve/3cb090d9d0b4c897281fdcac7765c0f3a888c49f/";
const MASK_SIZE = LOW; // 256: decoder low-res mask the guards measure
const GRAPHS = ["vision_encoder", "mask_decoder", "memory_attention", "memory_encoder"];

let runtime = null;
let loading = null;
const status = {
  // Per-frame numbers of the last run; see propagate().
  trace: [], state: "idle", device: "", error: "", note: "", stoppedAt: null, lastFrame: null };

function maskArea(mask) {
  let count = 0;
  for (const value of mask) if (value) count += 1;
  return count;
}

export const TRACK_LIMITS = { pad: 0.03, side: 1.6, growth: 2.2, shrink: 0.25, seedGrowth: 1.6, slowGrowth: 1.25, slowWindow: 12, scene: 34, confidence: 0.55, overlap: 0.25, drop: 0.92, window: 8, logit: 0.35 };

/**
 * A fixed score floor is machine-dependent: the same clip scores 0.68 on CPU
 * and 0.84 on this GPU. What does not change is that a healthy run holds its
 * own level, so the check is a drop against the recent average instead.
 */
export function scoreCollapsed(score, baseline) {
  return Boolean(baseline) && score < baseline * TRACK_LIMITS.drop;
}

/**
 * How much of the smaller mask is shared by both, 0..1.
 * Some drifts keep the area and even the score, and only lose the overlap;
 * this catches those. Measured on the reference clip, the score drops from
 * 0.98 to 0.68 on the frame the subject first breaks, so both checks earn
 * their place: the score for a bad frame, the overlap for a quiet jump.
 */
export function maskOverlap(previous, current) {
  if (!previous || !current || previous.length !== current.length) return 1;
  let shared = 0;
  let before = 0;
  let after = 0;
  for (let index = 0; index < current.length; index += 1) {
    const a = previous[index];
    const b = current[index];
    if (a) before += 1;
    if (b) after += 1;
    if (a && b) shared += 1;
  }
  const smaller = Math.min(before, after);
  return smaller ? shared / smaller : 1;
}

/**
 * Coarse fingerprint of a frame: a 32x32 grey copy. Two frames of the same
 * scene differ by a few units; a flash or a cut changes almost every cell.
 */
export function frameSignature(pixels) {
  const cells = pixels.length / 4;
  const out = new Float32Array(cells);
  for (let index = 0; index < cells; index += 1) {
    const at = index * 4;
    out[index] = (pixels[at] * 0.299 + pixels[at + 1] * 0.587 + pixels[at + 2] * 0.114) / 255;
  }
  return out;
}

/** Mean absolute difference between two signatures, 0..1. */
export function signatureGap(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) sum += Math.abs(a[index] - b[index]);
  return sum / a.length;
}

/** True when the frame itself changed, before any mask is even attempted. */
export function sceneChanged(gap) {
  return gap * 255 > TRACK_LIMITS.scene;
}

/** Box for the next frame, in mask pixels, never past the seed's size. */
export function promptBox(bounds, seedWidth, seedHeight) {
  const padX = (bounds.maxX - bounds.minX) * TRACK_LIMITS.pad;
  const padY = (bounds.maxY - bounds.minY) * TRACK_LIMITS.pad;
  let minX = bounds.minX - padX;
  let maxX = bounds.maxX + padX;
  let minY = bounds.minY - padY;
  let maxY = bounds.maxY + padY;
  const limitX = seedWidth * TRACK_LIMITS.side;
  const limitY = seedHeight * TRACK_LIMITS.side;
  if (maxX - minX > limitX) {
    const middle = (minX + maxX) / 2;
    minX = middle - limitX / 2;
    maxX = middle + limitX / 2;
  }
  if (maxY - minY > limitY) {
    const middle = (minY + maxY) / 2;
    minY = middle - limitY / 2;
    maxY = middle + limitY / 2;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * True when the mask left the subject: it either swallowed far more than the
 * frame before it, or lost almost all of it.
 */
export function maskDrifted(area, previousArea) {
  if (!previousArea) return false;
  return area > previousArea * TRACK_LIMITS.growth || area < previousArea * TRACK_LIMITS.shrink;
}

/** Cumulative growth against the original user seed, across all chunks. */
export function seedGrowthExceeded(area, seedArea) {
  if (!seedArea) return false;
  return area > seedArea * TRACK_LIMITS.seedGrowth;
}

/**
 * Slow inflation guard: compare the current area with the oldest area still in
 * the rolling window. A few percent per frame is invisible frame-to-frame, but
 * over a dozen frames it is the runaway growth users actually see.
 */
export function slowGrowthExceeded(area, recentAreas = []) {
  const baseline = recentAreas[0];
  if (!baseline || recentAreas.length < TRACK_LIMITS.slowWindow) return false;
  return area > baseline * TRACK_LIMITS.slowGrowth;
}

/** The features this browser can actually give a device, or null without WebGPU. */
async function gpuFeatures() {
  if (typeof navigator === "undefined" || !navigator.gpu) return null;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return adapter ? adapter.features : null;
  } catch {
    return null;
  }
}


/** Raw RGBA of a tiny copy, cheap enough to do on every frame. */
function framePixels(image, width, height) {
  const small = imageCanvas(image, 32, 32);
  return small.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, 32, 32).data;
}

function imageCanvas(image, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(image, 0, 0, width, height);
  return canvas;
}

function pixelsFor(image) {
  // Sam2ImageProcessorFast: resize to a 1024 square, rescale, normalize, NCHW.
  const context = imageCanvas(image, SIZE, SIZE).getContext("2d", { willReadFrequently: true });
  const { data } = context.getImageData(0, 0, SIZE, SIZE);
  const plane = SIZE * SIZE;
  const pixels = new Float32Array(3 * plane);
  for (let index = 0, at = 0; index < data.length; index += 4, at += 1) {
    pixels[at] = (data[index] / 255 - MEAN[0]) / STD[0];
    pixels[plane + at] = (data[index + 1] / 255 - MEAN[1]) / STD[1];
    pixels[2 * plane + at] = (data[index + 2] / 255 - MEAN[2]) / STD[2];
  }
  return pixels;
}

/**
 * Keeps only the largest 4-connected blob. The decoder can leave a speck
 * beside the subject, and the outline must not be traced around the speck.
 */
export function largestBlob(mask, width, height) {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  let best = null;
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    let top = 0;
    stack[top] = start;
    top += 1;
    seen[start] = 1;
    const blob = [];
    while (top > 0) {
      top -= 1;
      const at = stack[top];
      blob.push(at);
      const x = at % width;
      const y = (at - x) / width;
      if (x > 0 && mask[at - 1] && !seen[at - 1]) { seen[at - 1] = 1; stack[top] = at - 1; top += 1; }
      if (x < width - 1 && mask[at + 1] && !seen[at + 1]) { seen[at + 1] = 1; stack[top] = at + 1; top += 1; }
      if (y > 0 && mask[at - width] && !seen[at - width]) { seen[at - width] = 1; stack[top] = at - width; top += 1; }
      if (y < height - 1 && mask[at + width] && !seen[at + width]) { seen[at + width] = 1; stack[top] = at + width; top += 1; }
    }
    if (!best || blob.length > best.length) best = blob;
  }
  if (!best) return mask;
  const kept = new Uint8Array(mask.length);
  for (const at of best) kept[at] = 1;
  return kept;
}

/** Moore-neighbour tracing of the largest blob, in mask pixels. */
function traceContour(mask, width, height) {
  let start = -1;
  for (let index = 0; index < mask.length; index += 1) {
    if (mask[index]) { start = index; break; }
  }
  if (start < 0) return [];
  const at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : mask[y * width + x]);
  const startX = start % width;
  const startY = Math.floor(start / width);
  // Clockwise, starting west: the search resumes from the pixel we came from.
  const stepX = [-1, -1, 0, 1, 1, 1, 0, -1];
  const stepY = [0, -1, -1, -1, 0, 1, 1, 1];
  const points = [];
  let x = startX;
  let y = startY;
  let direction = 7;
  for (let guard = 0; guard < width * height * 4; guard += 1) {
    points.push([x, y]);
    let found = false;
    for (let turn = 0; turn < 8; turn += 1) {
      const next = (direction + 1 + turn) % 8;
      const nx = x + stepX[next];
      const ny = y + stepY[next];
      if (at(nx, ny)) {
        x = nx;
        y = ny;
        // Resume from the neighbour we just came from.
        direction = (next + 4) % 8;
        found = true;
        break;
      }
    }
    if (!found) break;
    if (x === startX && y === startY && points.length > 2) break;
  }
  return points;
}

/** Ramer-Douglas-Peucker, so a 400-point contour becomes a usable polygon. */
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    const [x1, y1] = points[first];
    const [x2, y2] = points[last];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const norm = Math.hypot(dx, dy) || 1;
    let farthest = -1;
    let distance = tolerance;
    for (let index = first + 1; index < last; index += 1) {
      const [px, py] = points[index];
      const measured = Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / norm;
      if (measured > distance) { distance = measured; farthest = index; }
    }
    if (farthest > 0) {
      keep[farthest] = 1;
      stack.push([first, farthest], [farthest, last]);
    }
  }
  return points.filter((_, index) => keep[index]);
}

function maskToPolygon(mask, width, height) {
  // Upscale without smoothing: a smoothed edge crosses the threshold one pixel
  // outside the mask and, fed back as the next prompt, inflates it every frame.
  const small = document.createElement("canvas");
  small.width = MASK_SIZE;
  small.height = MASK_SIZE;
  const smallContext = small.getContext("2d");
  const image = smallContext.createImageData(MASK_SIZE, MASK_SIZE);
  for (let index = 0; index < mask.length; index += 1) {
    const value = mask[index] ? 255 : 0;
    image.data[index * 4] = value;
    image.data[index * 4 + 1] = value;
    image.data[index * 4 + 2] = value;
    image.data[index * 4 + 3] = 255;
  }
  smallContext.putImageData(image, 0, 0);
  const large = document.createElement("canvas");
  large.width = SIZE;
  large.height = SIZE;
  const largeContext = large.getContext("2d", { willReadFrequently: true });
  largeContext.imageSmoothingEnabled = false;
  largeContext.drawImage(small, 0, 0, SIZE, SIZE);
  const { data } = largeContext.getImageData(0, 0, SIZE, SIZE);
  const smooth = new Uint8Array(SIZE * SIZE);
  for (let index = 0; index < smooth.length; index += 1) smooth[index] = data[index * 4] > 127 ? 1 : 0;

  // Trace the inside of the boundary: the contour follower walks foreground
  // pixel centers, which sit half a pixel outside the true edge. Eroding by
  // one pixel before tracing pulls the polygon back onto the object.
  const inner = new Uint8Array(SIZE * SIZE);
  for (let y = 1; y < SIZE - 1; y += 1) {
    for (let x = 1; x < SIZE - 1; x += 1) {
      const at = y * SIZE + x;
      if (smooth[at] && smooth[at - 1] && smooth[at + 1] && smooth[at - SIZE] && smooth[at + SIZE]) inner[at] = 1;
    }
  }
  const contour = traceContour(inner, SIZE, SIZE);
  if (contour.length < 3) return [];
  const scaleX = width / SIZE;
  const scaleY = height / SIZE;
  const simplified = simplify(contour, 1.5);
  return simplified.map(([x, y]) => [x * scaleX, y * scaleY]);
}

async function loadImage(source) {
  if (typeof source === "string") {
    const image = new Image();
    image.src = source;
    await image.decode();
    return image;
  }
  return source;
}

function seedBoxFrom(polygon, width, height) {
  if (!polygon?.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of polygon) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const scaleX = SIZE / width;
  const scaleY = SIZE / height;
  return [minX * scaleX, minY * scaleY, maxX * scaleX, maxY * scaleY];
}


async function fetchBytes(url) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`No se pudo descargar ${url} (${response.status}).`);
      return await response.arrayBuffer();
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw new Error(`No se pudo descargar ${url}: ${lastError?.message || lastError}`);
}

// ORT Web refuses two WebGPU sessions being created concurrently, so the
// four graphs open one at a time (the reference loop does the same).
async function createSession(ort, name, providers) {
  const model = await fetchBytes(`${MODEL_ROOT}${name}.onnx`);
  if (name === "vision_encoder") fixVisionShape(model);
  return ort.InferenceSession.create(model, {
    executionProviders: providers,
    graphOptimizationLevel: "all",
  });
}

let forceWasm = false;

async function load() {
  if (runtime) return runtime;
  if (loading) return loading;
  loading = (async () => {
    status.state = "loading";
    status.error = "";
    const ort = await import("onnxruntime-web/webgpu");
    const providers = (!forceWasm && (await gpuFeatures())) ? ["webgpu"] : ["wasm"];
    try {
      const sessions = {};
      for (const name of GRAPHS) {
        sessions[name] = await createSession(ort, name, providers);
      }
      const params = parseParams(await fetchBytes(paramsUrl));
      runtime = {
        ort, params, providers, variant: "sam2.1-video-fp32",
        vision: sessions.vision_encoder,
        decoder: sessions.mask_decoder,
        attention: sessions.memory_attention,
        memEncoder: sessions.memory_encoder,
      };
      status.state = "ready";
      status.device = providers[0];
      document.documentElement.dataset.sam2 = JSON.stringify({ available: true, device: providers[0] });
      return runtime;
    } catch (error) {
      status.state = "failed";
      status.error = error?.message || String(error);
      throw error;
    }
  })().finally(() => { loading = null; });
  return loading;
}

function bestLowMask(logits, scores) {
  // The jax decoder returns ONE mask (shape [1,1,256,256]) but three IoU
  // scores, so the best-score index can point past the single mask buffer.
  // Clamp to the masks actually present: with 3 scores and 1 mask, always 0.
  const available = Math.max(1, Math.floor(logits.length / (MASK_SIZE * MASK_SIZE)));
  let best = 0;
  for (let index = 1; index < Math.min(scores.length, available); index += 1) {
    if (scores[index] > scores[best]) best = index;
  }
  const clamped = Math.min(best, available - 1);
  const offset = clamped * MASK_SIZE * MASK_SIZE;
  const mask = new Uint8Array(MASK_SIZE * MASK_SIZE);
  for (let index = 0; index < mask.length; index += 1) {
    mask[index] = logits[offset + index] > TRACK_LIMITS.logit ? 1 : 0;
  }
  return largestBlob(mask, MASK_SIZE, MASK_SIZE);
}

async function seedBoxFromMask(seedMask, width, height) {
  if (!seedMask) return null;
  const maskImg = await loadImage(seedMask);
  const canvas = imageCanvas(maskImg, width, height);
  const { data } = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, width, height);
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] < 128) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  // Hand-painted seeds are usually several brush dabs. Their overall bbox can
  // cover the whole frame, and a box that big makes SAM 2 segment everything:
  // measured ~90% of the frame as "object". When the paint is sparse inside
  // its own bbox, anchor on the largest connected blob instead.
  const painted = new Uint8Array(width * height);
  let paintedCount = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] < 128) continue;
      painted[y * width + x] = 1;
      paintedCount += 1;
    }
  }
  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;
  const sparse = paintedCount < boxW * boxH * 0.35;
  const huge = boxW > width * 0.55 || boxH > height * 0.55;
  let anchor = [minX, minY, maxX, maxY];
  if (sparse && huge) {
    const blob = largestBlob(painted, width, height);
    let bx1 = width, by1 = height, bx2 = -1, by2 = -1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (!blob[y * width + x]) continue;
        if (x < bx1) bx1 = x;
        if (x > bx2) bx2 = x;
        if (y < by1) by1 = y;
        if (y > by2) by2 = y;
      }
    }
    if (bx2 >= 0) {
      // 20% slack so the box holds the whole dab plus its edges.
      const padX = (bx2 - bx1 + 1) * 0.2;
      const padY = (by2 - by1 + 1) * 0.2;
      anchor = [
        Math.max(0, bx1 - padX), Math.max(0, by1 - padY),
        Math.min(width - 1, bx2 + padX), Math.min(height - 1, by2 + padY),
      ];
    }
  }
  return [anchor[0] * SIZE / width, anchor[1] * SIZE / height, anchor[2] * SIZE / width, anchor[3] * SIZE / height];
}

function freshGuard() {
  return {
    mask: null, area: null, signature: null,
    scores: [], recentAreas: [],
    seedSize: null, seedArea: null,
    cond: new Map(), nonCond: new Map(), memPos: null, visionPos: null,
    lastFrameIndex: null, numFrames: 0,
  };
}

// Survives between chunks of the same run; see propagate().
let guard = freshGuard();

/**
 * CPU copy of a tensor. On the WebGPU backend `tensor.data` throws for
 * GPU-resident tensors, so every read goes through getData() when present.
 * This was the silent first-chunk killer: empty feats/masks, zero layers.
 */
async function tensorData(tensor) {
  if (!tensor) return new Float32Array(0);
  if (typeof tensor.getData === "function") {
    const out = await tensor.getData();
    return out instanceof Float32Array ? out : Float32Array.from(out);
  }
  const d = tensor.data;
  return d instanceof Float32Array ? d : Float32Array.from(d);
}

/** Dispose every tensor a session run handed back (WebGPU buffers included). */
function disposeAll(outputs) {
  if (!outputs) return;
  for (const key of Object.keys(outputs)) {
    try { outputs[key]?.dispose?.(); } catch { /* already gone */ }
  }
}

/**
 * Encodes one frame and stores its memory. Conditioning frames decode with
 * the seed box; tracked frames decode with memory-conditioned features.
 * Returns the low-res mask the guards judge.
 */
async function runFrame(rt, image, frameIndex, { box, reverse = false } = {}) {
  const { ort, vision, decoder, memEncoder, params } = rt;
  const px = new ort.Tensor("float32", pixelsFor(image), [1, 3, SIZE, SIZE]);
  const vis = await vision.run({ pixel_values: px });
  px.dispose();

  const feats2 = await tensorData(vis.feats2);
  if (!guard.visionPos) guard.visionPos = toSeq(await tensorData(vis.pos2), HIDDEN);

  let pix;
  let points;
  let labels;
  if (box) {
    pix = new ort.Tensor("float32", withoutMemory(feats2, params), [1, HIDDEN, 64, 64]);
    points = new ort.Tensor("float32", Float32Array.from(box), [1, 1, 2, 2]);
    labels = new ort.Tensor("int32", new Int32Array([2, 3]), [1, 1, 2]);
  } else {
    pix = new ort.Tensor("float32", await conditionedFeatures(rt, frameIndex, feats2, reverse), [1, HIDDEN, 64, 64]);
    points = new ort.Tensor("float32", new Float32Array([0, 0]), [1, 1, 1, 2]);
    labels = new ort.Tensor("int32", new Int32Array([-1]), [1, 1, 1]);
  }

  const dec = await decoder.run({
    feats0: vis.feats0,
    feats1: vis.feats1,
    feats2: pix,
    input_points: points,
    input_labels: labels,
  });
  pix.dispose();
  points.dispose();
  labels.dispose();

  const scores = Array.from(await tensorData(dec.iou_scores));
  const mask = bestLowMask(await tensorData(dec.pred_masks), scores);
  const objectScore = (await tensorData(dec.object_score_logits))[0];
  const pointerData = Float32Array.from(await tensorData(dec.object_pointer));

  const mem = await memEncoder.run({
    vision_features: vis.feats2,
    pred_masks_high_res: dec.high_res_masks,
    object_score_logits: new ort.Tensor("float32", new Float32Array([objectScore]), [1, 1]),
    is_mask_from_pts: new ort.Tensor("bool", new Uint8Array([box ? 1 : 0]), [1]),
  });
  const entry = {
    feat: roundBf16(Float32Array.from(await tensorData(mem.memory_tokens))),
    pointer: pointerData,
  };
  if (!guard.memPos) guard.memPos = Float32Array.from(await tensorData(mem.memory_pos_enc));
  disposeAll(vis);
  disposeAll(dec);
  disposeAll(mem);

  const store = box ? guard.cond : guard.nonCond;
  store.set(frameIndex, entry);
  pruneBank(frameIndex, reverse);
  return { mask, scores, confident: Math.max(...scores, 0), objectScore };
}

/** Memory-conditioned feats2 for a tracked frame (memory_attention graph). */
async function conditionedFeatures(rt, frameIndex, feats2, reverse) {
  const memories = new Map([...guard.cond, ...guard.nonCond]);
  const plan = planMemoryBank(frameIndex, {
    condFrames: [...guard.cond.keys()],
    nonCondHas: (t) => guard.nonCond.has(t),
    numFrames: Math.max(guard.numFrames, frameIndex + 1),
    reverse,
  });
  if (!plan.blocks.length) throw new Error("SAM 2.1: banco de memoria vacío.");
  const { spatial, spatialPos } = assembleSpatial(plan, memories, guard.memPos, rt.params.tpos);
  const { pointer, pointerPos, tokens } = assemblePointers(plan, memories, rt.params, plan.maxPtrs);
  const feeds = {
    current_vision_features: new rt.ort.Tensor("float32", toSeq(feats2, HIDDEN), [TOKENS, 1, HIDDEN]),
    current_vision_position_embeddings: new rt.ort.Tensor("float32", guard.visionPos, [TOKENS, 1, HIDDEN]),
    spatial_memory: new rt.ort.Tensor("float32", spatial, [plan.blocks.length * TOKENS, 1, MEM]),
    spatial_memory_position_embeddings: new rt.ort.Tensor("float32", spatialPos, [plan.blocks.length * TOKENS, 1, MEM]),
    pointer_memory: new rt.ort.Tensor("float32", pointer, [tokens, 1, MEM]),
    pointer_memory_position_embeddings: new rt.ort.Tensor("float32", pointerPos, [tokens, 1, MEM]),
  };
  const res = await rt.attention.run(feeds);
  const out = await tensorData(res.conditioned_features);
  disposeAll(feeds);
  disposeAll(res);
  return toNchw(out, HIDDEN);
}

/** Keeps only memories that can still be used (latest frames or near a cond). */
function pruneBank(idx, reverse) {
  // Keep what planMemoryBank can still select: the latest 16 tracked frames
  // in the run direction, plus anything near a conditioning frame (the
  // propagation may walk back toward it in the other direction).
  for (const t of [...guard.nonCond.keys()]) {
    const dist = reverse ? t - idx : idx - t;
    const recent = dist >= 0 && dist < 16;
    const nearCond = [...guard.cond.keys()].some((c) => Math.abs(t - c) < 16);
    if (!recent && !nearCond) guard.nonCond.delete(t);
  }
}

/**
 * One chunk, same contract as before. The first slot of the chunk is the
 * conditioning frame on a fresh run (`seedMask`) or on later chunks
 * (`seedPolygon`): re-decoding it with its box refreshes the pointer, then
 * tracked frames follow by memory. The bank persists across chunks.
 */
async function propagate(body, shots) {
  const rt = await load();
  const width = Number(body.width) || SIZE;
  const height = Number(body.height) || SIZE;
  const frames = body.frames || [];
  const indices = body.frameIndices || frames.map((_, index) => index);
  const started = performance.now();
  const polygons = {};

  const freshRun = Boolean(body.seedMask) || Boolean(body.seedPolygon);
  if (freshRun) {
    guard = freshGuard();
    status.trace = [];
  }
  status.stoppedAt = null;
  guard.numFrames = Math.max(guard.numFrames, ...indices.map((i) => i + 1), 1);

  const box = seedBoxFrom(body.seedPolygon, width, height)
    || (await seedBoxFromMask(body.seedMask, width, height));
  if (!box) throw new Error("SAM 2 en el navegador necesita una máscara semilla.");

  if (!guard.seedSize) {
    guard.seedSize = {
      width: ((box[2] - box[0]) * MASK_SIZE) / SIZE,
      height: ((box[3] - box[1]) * MASK_SIZE) / SIZE,
    };
  }
  let seedArea = guard.seedArea;
  const recentAreas = guard.recentAreas;
  const recentScores = guard.scores;
  let previousArea = guard.area;
  let previousMask = guard.mask;
  let previousSignature = guard.signature;
  const reverse = indices.length > 1 && indices[1] < indices[0];
  // The conditioning mask is a coarse anchor: comparing the first tracked
  // frame against it reports "growth" or "shrink" that never happened.
  let trackedFrames = 0;

  for (let index = 0; index < frames.length; index += 1) {
    const image = await loadImage(shots?.[index]?.image || frames[index]);
    const signature = frameSignature(framePixels(image, width, height));
    if (sceneChanged(signatureGap(previousSignature, signature))) {
      status.stoppedAt = { frame: indices[index], reason: "scene" };
      guard.signature = signature;
      break;
    }
    previousSignature = signature;

    // Conditioning happens once per run (the user's seed frame). Later
    // chunks start on a carry frame that is already in the bank, so it is
    // tracked by memory like every other frame — re-boxing it here used to
    // overwrite the conditioning memory and lose the outline at boundaries.
    const isCond = freshRun && index === 0;
    let result;
    try {
      result = await runFrame(rt, image, indices[index], isCond ? { box, reverse } : { reverse });
    } catch (error) {
      if (runtime?.providers?.[0] !== "webgpu") throw error;
      status.note = "wasm";
      forceWasm = true;
      runtime = null;
      const wasmRt = await load();
      result = await runFrame(wasmRt, image, indices[index], isCond ? { box, reverse } : { reverse });
    }
    const { mask, scores, confident } = result;
    const polygon = maskToPolygon(mask, width, height);
    if (index === 0) {
      let positives = 0;
      for (const value of mask) if (value) positives += 1;
      status.lastFrame = { scores, positives, points: polygon.length, size: [width, height], box };
    }
    const area = maskArea(mask);
    const overlap = maskOverlap(previousMask, mask);
    status.trace.push({ frame: indices[index], score: Number(confident.toFixed(3)), area, overlap: Number(overlap.toFixed(3)) });
    if (status.trace.length > 400) status.trace.shift();
    const baseline = recentScores.length
      ? recentScores.reduce((sum, value) => sum + value, 0) / recentScores.length
      : 0;
    // The conditioning frame's confidence is measured against the seed box,
    // not against tracking: with a thin hand-painted seed it reads ~0 even
    // though the mask is fine, and poisoning the window with it made the
    // first real tracked frames trip the floor on a repainted second run.
    // Conditioning never enters the score window, and the first tracked
    // frame of a chunk is exempt from the absolute floor (collapse vs the
    // tracked baseline still applies once the window has real samples).
    const isFirstTracked = !isCond && !guard.area;
    if (!isCond && recentScores.length >= 4) {
      const collapsed = scoreCollapsed(confident, baseline);
      const belowFloor = !isFirstTracked && confident < TRACK_LIMITS.confidence;
      if (collapsed || belowFloor) {
        status.stoppedAt = { frame: indices[index], reason: "score" };
        guard.signature = signature;
        break;
      }
    }
    if (!isCond) {
      recentScores.push(confident);
      if (recentScores.length > TRACK_LIMITS.window) recentScores.shift();
    }
    if (recentScores.length > TRACK_LIMITS.window) recentScores.shift();
    // The area baseline comes from tracked frames only: conditioning is a
    // coarse anchor and can legitimately cover far more than the subject.
    if (!seedArea && area && !isCond) {
      seedArea = area;
      guard.seedArea = seedArea;
    }
    const firstTracked = !isCond && trackedFrames === 0;
    const drifted = firstTracked ? false : maskDrifted(area, previousArea);
    if (!isCond && (drifted || seedGrowthExceeded(area, seedArea) || slowGrowthExceeded(area, recentAreas))) {
      status.stoppedAt = { frame: indices[index], reason: "mask" };
      guard.signature = signature;
      break;
    }
    if (overlap < TRACK_LIMITS.overlap) {
      status.stoppedAt = { frame: indices[index], reason: "mask" };
      guard.signature = signature;
      break;
    }

    if (polygon.length >= 3) polygons[String(indices[index])] = polygon;
    guard.lastFrameIndex = indices[index];
    previousArea = area;
    previousMask = mask;
    recentAreas.push(area);
    if (recentAreas.length > TRACK_LIMITS.slowWindow) recentAreas.shift();
    guard.area = area;
    guard.mask = mask;
    guard.signature = signature;
    guard.scores = recentScores;
    if (!isCond) trackedFrames += 1;
  }

  return {
    polygons,
    msPerFrame: Math.round((performance.now() - started) / Math.max(1, frames.length)),
    stoppedAt: status.stoppedAt ? status.stoppedAt.frame : null,
  };
}

export function createSam2Web() {
  return {
    get available() { return true; },
    status: () => ({ ...status }),
    load,
    /**
     * Coarse 32x32 grey fingerprint of a frame. The controller uses it to tell
     * a one-frame flash (both neighbours still show the same scene) from a cut,
     * so a run that stopped on the flash restarts on a frame it can follow.
     */
    signature: (image) => frameSignature(framePixels(image, 32, 32)),
    sameScene: (a, b) => !sceneChanged(signatureGap(a, b)),
    /** Free every session and the bank; the next load() rebuilds them. */
    async unload() {
      const active = runtime;
      runtime = null;
      guard = freshGuard();
      for (const key of ["vision", "decoder", "attention", "memEncoder"]) {
        try { await active?.[key]?.release?.(); } catch { /* already released */ }
      }
      status.state = "idle";
      status.device = "";
      status.error = "";
      status.note = "";
      status.lastFrame = null;
      document.documentElement.dataset.sam2 = JSON.stringify({ available: false, device: "" });
    },
    propagate,
    /** One conditioning frame, with the numbers that explain an empty mask. */
    async diagnose({ image, box, width = SIZE, height = SIZE }) {
      const rt = await load();
      const saved = guard;
      guard = freshGuard();
      try {
        const { mask, scores } = await runFrame(rt, image, 0, { box });
        let positives = 0;
        for (const value of mask) if (value) positives += 1;
        return { variant: rt.variant || "", device: status.device, scores, positives, polygonPoints: maskToPolygon(mask, width, height).length, size: [width, height] };
      } finally {
        guard = saved;
      }
    },
  };
}
