/**
 * SAM 2.1 tiny in the browser, on ONNX Runtime Web.
 *
 * The video predictor needs its memory bank, which the ONNX export does not
 * carry, so every frame is segmented on its own and prompted with the box of
 * the previous mask. On the reference clip that tracks at IoU 0.900 against
 * the detector's outline, against 0.916 for the full video predictor.
 *
 * Two ONNX graphs: the image encoder (once per frame) and the prompt encoder
 * plus mask decoder (cheap enough to run per frame as well).
 */

const MODEL_ROOT = "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/main/onnx/";
// q4f16 is 33 MB total and needs WebGPU fp16; int8 is the fallback for devices
// without shader-f16, and still runs on wasm when WebGPU is missing entirely.
// fp16 is the only precision that returns correct masks on WebGPU: q4f16 comes
// back with zeroed IoU scores and int8 dies inside DequantizeLinear. int8 stays
// as the fallback for machines without shader-f16, where it has to run on wasm.
const VARIANTS = [
  // shader-f16 is not universal. Without it Dawn still returns an adapter and
  // ORT still builds the session, then dies compiling the first pipeline.
  { encoder: "vision_encoder_fp16", decoder: "prompt_encoder_mask_decoder_fp16", providers: ["webgpu"], features: ["shader-f16"] },
  // No fp32 or q4 graph here on purpose: fp32 is 134 MB and takes the tab
  // down, and q4 is unverified on this pipeline (q4f16 returned zero scores).
  { encoder: "vision_encoder_int8", decoder: "prompt_encoder_mask_decoder_int8", providers: ["wasm"] },
];
// In order of preference, each one a step down from the previous.
const CHAIN = VARIANTS.map((item) => item.encoder);
const SIZE = 1024;
const MASK_SIZE = 256;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

let runtime = null;
let loading = null;
const status = {
  // Per-frame numbers of the last run; see propagate().
  trace: [], state: "idle", device: "", error: "", note: "", stoppedAt: null };

/**
 * The prompt for the next frame is the previous mask's box, which makes the
 * box and the mask feed each other: every frame the box grows a little and
 * segments a little more. A subject does not grow, so the box may not either.
 */
export const TRACK_LIMITS = { pad: 0.03, side: 1.6, growth: 2.2, shrink: 0.25, scene: 34, confidence: 0.55, overlap: 0.25, drop: 0.92, window: 8 };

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

function maskArea(mask) {
  let count = 0;
  for (const value of mask) if (value) count += 1;
  return count;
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

async function fetchBytes(url) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`No se pudo descargar ${url} (${response.status}).`);
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw new Error(`No se pudo descargar ${url}: ${lastError?.message || lastError}`);
}

async function createSession(ort, base, providers) {
  const model = await fetchBytes(`${MODEL_ROOT}${base}.onnx`);
  // The weights live in a sibling file, so ORT Web has to be handed them.
  const data = await fetchBytes(`${MODEL_ROOT}${base}.onnx_data`);
  return ort.InferenceSession.create(model, {
    executionProviders: providers,
    graphOptimizationLevel: "all",
    externalData: [{ path: `${base}.onnx_data`, data }],
  });
}

async function load(force = "") {
  // endsWith so "fp16" selects vision_encoder_fp16 without also matching the
  // plain fp32 graph, which starts with the same prefix.
  if (runtime && (!force || runtime.variant === force || runtime.variant.endsWith(force))) return runtime;
  if (loading) return loading;
  loading = (async () => {
    status.state = "loading";
    status.error = "";
    const ort = await import("onnxruntime-web/webgpu");
    let lastError = null;
    // Only a variant name narrows the list; anything else would match nothing
    // and fail with an empty error.
    const hint = typeof force === "string" ? force : "";
    let candidates = hint ? VARIANTS.filter((item) => item.encoder === hint || item.encoder.endsWith(hint)) : VARIANTS;
    if (!hint) {
      const features = await gpuFeatures();
      candidates = candidates.filter((item) => !item.features || (features && item.features.every((name) => features.has(name))));
      // Every GPU graph ruled out: the wasm one is the last resort.
      if (!candidates.length) candidates = [VARIANTS[VARIANTS.length - 1]];
    }
    for (const variant of candidates) {
      try {
        const encoder = await createSession(ort, variant.encoder, variant.providers);
        const decoder = await createSession(ort, variant.decoder, variant.providers);
        runtime = { ort, encoder, decoder, variant: variant.encoder };
        status.state = "ready";
        status.device = variant.providers[0];
        return runtime;
      } catch (error) {
        lastError = error;
      }
    }
    status.state = "failed";
    status.error = lastError?.message || String(lastError);
    throw lastError;
  })().finally(() => { loading = null; });
  return loading;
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

function bestMask(logits, scores, count) {
  let best = 0;
  for (let index = 1; index < count; index += 1) {
    if (scores[index] > scores[best]) best = index;
  }
  const offset = best * MASK_SIZE * MASK_SIZE;
  const mask = new Uint8Array(MASK_SIZE * MASK_SIZE);
  for (let index = 0; index < mask.length; index += 1) {
    mask[index] = logits[offset + index] > 0 ? 1 : 0;
  }
  return largestBlob(mask, MASK_SIZE, MASK_SIZE);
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
  // Upscale through a canvas so the outline is smooth instead of 8-px blocks.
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
  largeContext.imageSmoothingEnabled = true;
  largeContext.drawImage(small, 0, 0, SIZE, SIZE);
  const { data } = largeContext.getImageData(0, 0, SIZE, SIZE);
  const smooth = new Uint8Array(SIZE * SIZE);
  for (let index = 0; index < smooth.length; index += 1) smooth[index] = data[index * 4] > 127 ? 1 : 0;

  const contour = traceContour(smooth, SIZE, SIZE);
  if (contour.length < 3) return [];
  const scaleX = width / SIZE;
  const scaleY = height / SIZE;
  const simplified = simplify(contour, 1.5);
  return simplified.map(([x, y]) => [x * scaleX, y * scaleY]);
}

function boundsOf(mask) {
  let minX = MASK_SIZE;
  let minY = MASK_SIZE;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < MASK_SIZE; y += 1) {
    for (let x = 0; x < MASK_SIZE; x += 1) {
      if (!mask[y * MASK_SIZE + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { minX, minY, maxX, maxY };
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

/**
 * Same contract as POST /api/sam2/track, resolved locally.
 * @returns {{polygons: Object<string, number[][]>, msPerFrame: number}}
 */
async function runFrame(runtime, image, box, width, height) {
  const { ort, encoder, decoder } = runtime;
  const pixels = pixelsFor(image);
  const embeddings = await encoder.run({ pixel_values: new ort.Tensor("float32", pixels, [1, 3, SIZE, SIZE]) });
  const outputs = await decoder.run({
    input_points: new ort.Tensor("float32", new Float32Array(0), [1, 1, 0, 2]),
    input_labels: new ort.Tensor("int64", new BigInt64Array(0), [1, 1, 0]),
    input_boxes: new ort.Tensor("float32", Float32Array.from(box), [1, 1, 4]),
    "image_embeddings.0": embeddings["image_embeddings.0"],
    "image_embeddings.1": embeddings["image_embeddings.1"],
    "image_embeddings.2": embeddings["image_embeddings.2"],
  });
  const scores = outputs.iou_scores.data;
  const mask = bestMask(outputs.pred_masks.data, scores, scores.length);
  return { mask, scores: Array.from(scores), polygon: maskToPolygon(mask, width, height) };
}

/**
 * One frame, dropping WebGPU for wasm once if the GPU cannot execute it.
 * A session can be created on WebGPU and still fail when Dawn compiles the
 * first compute pipeline, which is the failure a missing shader-f16 produces.
 */
async function runOne(image, box, width, height) {
  let active = await load();
  for (let step = 0; step < CHAIN.length; step += 1) {
    try {
      return await runFrame(active, image, box, width, height);
    } catch (error) {
      const at = CHAIN.indexOf(active.variant);
      const next = at >= 0 ? CHAIN[at + 1] : "";
      // Nothing left to try: the caller decides what to tell the user.
      if (!next) throw error;
      status.note = "wasm";
      runtime = null;
      active = await load(next);
    }
  }
  throw new Error("SAM 2 no pudo ejecutarse en ningún backend.");
}

async function propagate(body, shots) {
  await load();
  const width = Number(body.width) || SIZE;
  const height = Number(body.height) || SIZE;
  const frames = body.frames || [];
  const indices = body.frameIndices || frames.map((_, index) => index);

  let box = seedBoxFrom(body.seedPolygon, width, height);
  if (!box && body.seedMask) {
    const mask = await loadImage(body.seedMask);
    const canvas = imageCanvas(mask, width, height);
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
    if (maxX >= 0) box = [minX * SIZE / width, minY * SIZE / height, maxX * SIZE / width, maxY * SIZE / height];
  }
  if (!box) throw new Error("SAM 2 en el navegador necesita una máscara semilla.");

  const polygons = {};
  const started = performance.now();
  // The seed box is the only fixed reference: everything is measured against it.
  const seedWidth = ((box[2] - box[0]) * MASK_SIZE) / SIZE;
  const seedHeight = ((box[3] - box[1]) * MASK_SIZE) / SIZE;
  // The app sends the range in chunks, so the guards have to remember the last
  // frame of the previous chunk: resetting here let a drift cross a boundary
  // unseen and the run carried on to the end of the clip.
  if (body.seedMask) {
    guard = { mask: null, area: null, signature: null, scores: [] };
    status.trace = [];
  }
  let previousArea = guard.area;
  let previousMask = guard.mask;
  let previousSignature = guard.signature;
  // The score baseline has to cross chunk boundaries like the masks do: the
  // frame where the run breaks is usually the second or third of its chunk.
  const recentScores = guard.scores || [];
  status.stoppedAt = null;
  for (let index = 0; index < frames.length; index += 1) {
    const image = await loadImage(shots?.[index]?.image || frames[index]);
    // A flash or a cut changes the pixels themselves: noticing that first
    // means SAM is never asked to segment a scene it cannot know.
    const signature = frameSignature(framePixels(image, width, height));
    if (sceneChanged(signatureGap(previousSignature, signature))) {
      status.stoppedAt = { frame: indices[index], reason: "scene" };
      break;
    }
    previousSignature = signature;
    const { mask, scores, polygon } = await runOne(image, box, width, height);
    if (index === 0) {
      let positives = 0;
      for (const value of mask) if (value) positives += 1;
      status.lastFrame = { scores, positives, points: polygon.length, size: [width, height], box };
    }
    const confidence = scores.reduce((best, value) => (value > best ? value : best), 0);
    const area = maskArea(mask);
    const overlap = maskOverlap(previousMask, mask);
    // One line per frame: enough to tell afterwards which check should have
    // fired, without a debugger attached to the user's machine.
    status.trace.push({ frame: indices[index], score: Number(confidence.toFixed(3)), area, overlap: Number(overlap.toFixed(3)) });
    if (status.trace.length > 400) status.trace.shift();
    const baseline = recentScores.length
      ? recentScores.reduce((sum, value) => sum + value, 0) / recentScores.length
      : 0;
    if (recentScores.length >= 4 && (scoreCollapsed(confidence, baseline) || confidence < TRACK_LIMITS.confidence)) {
      status.stoppedAt = { frame: indices[index], reason: "score" };
      break;
    }
    recentScores.push(confidence);
    if (recentScores.length > TRACK_LIMITS.window) recentScores.shift();
    guard.scores = recentScores;
    // A jump this large is the mask leaving the subject, and dragging it on
    // would paint the whole body. Stop and say where.
    if (maskDrifted(area, previousArea)) {
      status.stoppedAt = { frame: indices[index], reason: "mask" };
      break;
    }
    // Same area, same confidence, different place: the mask moved to another
    // part of the frame, which is the drift the other two checks miss.
    if (overlap < TRACK_LIMITS.overlap) {
      status.stoppedAt = { frame: indices[index], reason: "mask" };
      break;
    }
    if (polygon.length >= 3) polygons[String(indices[index])] = polygon;
    const bounds = boundsOf(mask);
    if (bounds) {
      // boundsOf works on the 256² mask and the prompt box lives in the 1024²
      // frame: without the scale the next box is a quarter of the subject.
      const next = promptBox(bounds, seedWidth, seedHeight);
      const step = SIZE / MASK_SIZE;
      box = [next.minX * step, next.minY * step, next.maxX * step, next.maxY * step];
    }
    previousArea = area;
    previousMask = mask;
    guard = { mask, area, signature, scores: recentScores };
  }
  return {
    polygons,
    msPerFrame: Math.round((performance.now() - started) / Math.max(1, frames.length)),
    stoppedAt: status.stoppedAt ? status.stoppedAt.frame : null,
  };
}

// Survives between chunks of the same run; see propagate().
let guard = { mask: null, area: null, signature: null, scores: [] };

export function createSam2Web() {
  return {
    get available() { return true; },
    status: () => ({ ...status }),
    load,
    /** Free the GPU/CPU sessions; the next load() rebuilds them. */
    async unload() {
      const active = runtime;
      runtime = null;
      try { await active?.encoder?.release?.(); } catch { /* already released */ }
      try { await active?.decoder?.release?.(); } catch { /* already released */ }
      status.state = "idle";
      status.device = "";
      status.error = "";
      status.note = "";
      status.lastFrame = null;
      document.documentElement.dataset.sam2 = JSON.stringify({ available: false, device: "" });
    },
    propagate,
    /** One frame, with the numbers that explain an empty mask. */
    async diagnose({ image, box, width = SIZE, height = SIZE, variant = "" }) {
      await load(variant);
      const { mask, scores, polygon } = await runOne(image, box, width, height);
      let positives = 0;
      for (const value of mask) if (value) positives += 1;
      return { variant: runtime?.variant || "", device: status.device, scores, positives, polygonPoints: polygon.length, size: [width, height] };
    },
  };
}
