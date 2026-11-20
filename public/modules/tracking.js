const WORK_WIDTH = 640;
const MIN_PAIRS = 6;
const MIN_INLIERS = 5;
const PATCH_RADIUS = 5;
const SEARCH_RADIUS = 48;
const SEARCH_STEP = 4;
const INLIER_PX = 3.2;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function imageDimensions(image) {
  return {
    width: image.naturalWidth || image.width,
    height: image.naturalHeight || image.height,
  };
}

function layerBounds(layer) {
  const points = [];
  for (const [x, y] of layer.polygon || []) points.push([Number(x), Number(y)]);
  for (const edit of layer.brushEdits || []) points.push([Number(edit.x), Number(edit.y)]);
  if (!points.length) return null;
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

function pointInPolygon(x, y, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function samplePoints(layer, width, height) {
  const polygon = (layer.polygon || []).map(([x, y]) => [Number(x), Number(y)]);
  const brush = (layer.brushEdits || []).map((edit) => [Number(edit.x), Number(edit.y), Number(edit.radius || 1)]);
  const bounds = layerBounds(layer);
  if (!bounds) return [];
  const pad = Math.max(24, Math.min(width, height) * 0.08);
  const minX = Math.max(8, bounds.minX - pad);
  const minY = Math.max(8, bounds.minY - pad);
  const maxX = Math.min(width - 9, bounds.maxX + pad);
  const maxY = Math.min(height - 9, bounds.maxY + pad);
  const step = clamp(Math.round(Math.min(maxX - minX, maxY - minY) / 10), 10, 24);
  const points = [];
  const seen = new Set();
  const add = (x, y) => {
    const px = Math.round(x);
    const py = Math.round(y);
    const key = `${px}:${py}`;
    if (seen.has(key) || px < 8 || py < 8 || px >= width - 8 || py >= height - 8) return;
    if (polygon.length >= 3 && !pointInPolygon(px, py, polygon)) {
      const nearBrush = brush.some(([bx, by, radius]) => (px - bx) ** 2 + (py - by) ** 2 <= (radius + 8) ** 2);
      if (!nearBrush) return;
    }
    seen.add(key);
    points.push([px, py]);
  };
  for (let y = minY; y <= maxY; y += step) for (let x = minX; x <= maxX; x += step) add(x, y);
  for (const [x, y] of polygon) add(x, y);
  for (const [x, y] of brush) add(x, y);
  return points.slice(0, 180);
}

function toGray(image) {
  const { width: originalWidth, height: originalHeight } = imageDimensions(image);
  const scale = Math.min(1, WORK_WIDTH / Math.max(originalWidth, originalHeight));
  const width = Math.max(8, Math.round(originalWidth * scale));
  const height = Math.max(8, Math.round(originalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.imageSmoothingEnabled = true;
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const gray = new Float32Array(width * height);
  for (let index = 0; index < gray.length; index++) {
    const pixel = index * 4;
    gray[index] = pixels[pixel] * 0.299 + pixels[pixel + 1] * 0.587 + pixels[pixel + 2] * 0.114;
  }
  return { gray, width, height, originalWidth, originalHeight, scale: width / originalWidth, scaleY: height / originalHeight };
}

function patchScore(a, b, width, height, ax, ay, bx, by, radius) {
  let sumA = 0;
  let sumB = 0;
  let sumAA = 0;
  let sumBB = 0;
  let sumAB = 0;
  let count = 0;
  for (let y = -radius; y <= radius; y++) {
    const ayi = ay + y;
    const byi = by + y;
    if (ayi < 0 || byi < 0 || ayi >= height || byi >= height) return -1;
    const arow = ayi * width;
    const brow = byi * width;
    for (let x = -radius; x <= radius; x++) {
      const axi = ax + x;
      const bxi = bx + x;
      if (axi < 0 || bxi < 0 || axi >= width || bxi >= width) return -1;
      const av = a[arow + axi];
      const bv = b[brow + bxi];
      sumA += av;
      sumB += bv;
      sumAA += av * av;
      sumBB += bv * bv;
      sumAB += av * bv;
      count += 1;
    }
  }
  if (!count) return -1;
  const meanA = sumA / count;
  const meanB = sumB / count;
  const varA = sumAA - count * meanA * meanA;
  const varB = sumBB - count * meanB * meanB;
  if (varA <= 1e-6 || varB <= 1e-6) return 0;
  return (sumAB - count * meanA * meanB) / Math.sqrt(varA * varB);
}

function matchPoint(source, target, width, height, x, y, radius = SEARCH_RADIUS) {
  let best = { x, y, score: -Infinity };
  const evaluate = (dx, dy) => {
    const score = patchScore(source, target, width, height, x, y, x + dx, y + dy, PATCH_RADIUS);
    if (score > best.score) best = { x: x + dx, y: y + dy, score };
  };
  for (let dy = -radius; dy <= radius; dy += SEARCH_STEP) {
    for (let dx = -radius; dx <= radius; dx += SEARCH_STEP) evaluate(dx, dy);
  }
  const coarse = { ...best };
  for (let dy = -SEARCH_STEP; dy <= SEARCH_STEP; dy++) {
    for (let dx = -SEARCH_STEP; dx <= SEARCH_STEP; dx++) evaluate(Math.round(coarse.x - x + dx), Math.round(coarse.y - y + dy));
  }
  return best;
}

/** Fit q = [a -b; b a] p + [tx, ty] from point correspondences. */
export function fitSimilarity(pairs) {
  if (pairs.length < 3) return null;
  let sumPX = 0;
  let sumPY = 0;
  let sumQX = 0;
  let sumQY = 0;
  for (const { source, target } of pairs) {
    sumPX += source[0];
    sumPY += source[1];
    sumQX += target[0];
    sumQY += target[1];
  }
  const count = pairs.length;
  const meanPX = sumPX / count;
  const meanPY = sumPY / count;
  const meanQX = sumQX / count;
  const meanQY = sumQY / count;
  let denominator = 0;
  let sumA = 0;
  let sumB = 0;
  for (const { source, target } of pairs) {
    const px = source[0] - meanPX;
    const py = source[1] - meanPY;
    const qx = target[0] - meanQX;
    const qy = target[1] - meanQY;
    denominator += px * px + py * py;
    sumA += px * qx + py * qy;
    sumB += px * qy - py * qx;
  }
  if (denominator <= 1e-6) return null;
  const a = sumA / denominator;
  const b = sumB / denominator;
  const tx = meanQX - (a * meanPX - b * meanPY);
  const ty = meanQY - (b * meanPX + a * meanPY);
  return { a, b, tx, ty, scale: Math.hypot(a, b), angle: Math.atan2(b, a) };
}

function applyTransform(point, transform) {
  return [
    transform.a * point[0] - transform.b * point[1] + transform.tx,
    transform.b * point[0] + transform.a * point[1] + transform.ty,
  ];
}

function transformError(transform, pair) {
  const [x, y] = applyTransform(pair.source, transform);
  return Math.hypot(x - pair.target[0], y - pair.target[1]);
}

function robustSimilarity(pairs) {
  if (pairs.length < MIN_PAIRS) return null;
  let best = null;
  const iterations = 160;
  for (let index = 0; index < iterations; index++) {
    const sample = [];
    while (sample.length < 3) {
      const pair = pairs[Math.floor(Math.random() * pairs.length)];
      if (!sample.includes(pair)) sample.push(pair);
    }
    const transform = fitSimilarity(sample);
    if (!transform || transform.scale < 0.5 || transform.scale > 2 || Math.abs(transform.angle) > Math.PI / 4) continue;
    const inliers = pairs.filter((pair) => transformError(transform, pair) <= INLIER_PX);
    if (!best || inliers.length > best.inliers.length) best = { transform, inliers };
  }
  if (!best || best.inliers.length < MIN_INLIERS) return null;
  const refit = fitSimilarity(best.inliers);
  if (!refit || refit.scale < 0.5 || refit.scale > 2 || Math.abs(refit.angle) > Math.PI / 4) return null;
  return { transform: refit, inliers: best.inliers };
}

export function applySimilarityToLayer(layer, transform) {
  const updated = structuredClone(layer);
  if (Array.isArray(updated.polygon) && updated.polygon.length >= 3 && !updated.manualBlank) {
    const points = updated.polygon.map(([x, y]) => applyTransform([Number(x), Number(y)], transform));
    const kept = [];
    for (const point of points) {
      const previous = kept.at(-1);
      if (!previous || Math.hypot(point[0] - previous[0], point[1] - previous[1]) > 0.75) kept.push(point);
    }
    updated.polygon = kept.map(([x, y]) => [Number(x.toFixed(3)), Number(y.toFixed(3))]);
  }
  if (Array.isArray(updated.brushEdits)) {
    const radiusScale = clamp(transform.scale, 0.6, 1.6);
    updated.brushEdits = updated.brushEdits.map((edit) => {
      const [x, y] = applyTransform([Number(edit.x), Number(edit.y)], transform);
      return { ...edit, x: Number(x.toFixed(3)), y: Number(y.toFixed(3)), radius: Math.max(1, Number(edit.radius || 1) * radiusScale) };
    });
  }
  return updated;
}

/**
 * Track a layer between two browser images. Returns the same result shape as the
 * desktop Python tracker, plus the browser backend name for diagnostics.
 */
export async function trackLayerInBrowser({ previousImage, followingImage, layer, method = "motion" }) {
  if (!previousImage || !followingImage) return { tracked: false, reason: "missing-frame", score: 0 };
  const previousSize = imageDimensions(previousImage);
  const followingSize = imageDimensions(followingImage);
  if (previousSize.width !== followingSize.width || previousSize.height !== followingSize.height) {
    return { tracked: false, reason: "size-mismatch", score: 0 };
  }
  if (method === "fixed") {
    const fixed = structuredClone(layer);
    return { tracked: true, layer: fixed, hintLayer: structuredClone(fixed), confidence: 1, score: 1, mode: "fixed" };
  }
  const previous = toGray(previousImage);
  const following = toGray(followingImage);
  const points = samplePoints(layer, previous.originalWidth, previous.originalHeight)
    .map(([x, y]) => [x * previous.scale, y * previous.scaleY]);
  if (points.length < MIN_PAIRS) return { tracked: false, reason: "empty-mask", score: 0 };
  const pairs = [];
  const searchRadius = Math.max(16, Math.min(SEARCH_RADIUS, Math.round(Math.min(previous.width, previous.height) * 0.14)));
  let bestScore = -1;
  for (const [x, y] of points) {
    const match = matchPoint(previous.gray, following.gray, previous.width, previous.height, x, y, searchRadius);
    if (match.score > bestScore) bestScore = match.score;
    if (match.score < 0.55) continue;
    pairs.push({ source: [x, y], target: [match.x, match.y], score: match.score });
  }
  const robust = robustSimilarity(pairs);
  if (!robust) {
    return { tracked: false, reason: "photometric", score: 0, points: points.length, pairs: pairs.length, bestScore: Number(bestScore.toFixed(3)) };
  }
  const scale = previous.scale;
  const transform = {
    a: robust.transform.a,
    b: robust.transform.b,
    tx: robust.transform.tx / scale,
    ty: robust.transform.ty / previous.scaleY,
    scale: robust.transform.scale,
    angle: robust.transform.angle,
  };
  const updated = applySimilarityToLayer(layer, transform);
  const averageScore = robust.inliers.reduce((sum, pair) => sum + pair.score, 0) / robust.inliers.length;
  const confidence = clamp(0.45 + 0.55 * (robust.inliers.length / pairCount(pairs)) * clamp(averageScore, 0, 1), 0, 1);
  return {
    tracked: true,
    layer: updated,
    hintLayer: structuredClone(updated),
    confidence: Number(confidence.toFixed(4)),
    score: Number((robust.inliers.length / pairCount(pairs)).toFixed(4)),
    correlation: Number(averageScore.toFixed(4)),
    mode: "browser-affine",
    pairs: pairs.length,
    inliers: robust.inliers.length,
  };
}

function pairCount(pairs) {
  return Math.max(1, pairs.length);
}
