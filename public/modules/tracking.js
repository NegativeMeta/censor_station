const WORK_WIDTH = 640;
const MIN_PAIRS = 6;
const MIN_INLIERS = 5;
const PATCH_RADIUS = 5;
const SEARCH_RADIUS = 48;
const SEARCH_STEP = 4;
const INLIER_PX = 3.2;
const TEMPLATE_GATE = 0.5;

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

/** Rasterize the layer in working-frame coordinates so the whole masked region can
 * validate a candidate transform instead of trusting every sparse point match. */
function rasterizeMask(layer, width, height, scaleX, scaleY) {
  const polygon = (layer.polygon || []).map(([x, y]) => [Number(x) * scaleX, Number(y) * scaleY]);
  const brush = (layer.brushEdits || []).map((edit) => [
    Number(edit.x) * scaleX,
    Number(edit.y) * scaleY,
    Math.max(1, Number(edit.radius || 1)) * (scaleX + scaleY) / 2,
  ]);
  if (!polygon.length && !brush.length) return null;
  const mask = new Uint8Array(width * height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const insidePolygon = polygon.length >= 3 && pointInPolygon(x, y, polygon);
      const insideBrush = brush.some(([bx, by, radius]) => (x - bx) ** 2 + (y - by) ** 2 <= radius ** 2);
      if (!insidePolygon && !insideBrush) continue;
      mask[y * width + x] = 1;
      count += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (count < 40 || maxX < minX || maxY < minY) return null;
  return { mask, bounds: { minX, minY, maxX, maxY }, count };
}

/** Masked normalized correlation for a translation candidate. Only pixels inside
 * the layer count, so background outside the mask cannot win the match. */
function maskedCorrelation(a, b, width, height, maskInfo, dx, dy, stride = 2) {
  const { mask, bounds } = maskInfo;
  let count = 0;
  let sumA = 0;
  let sumB = 0;
  let sumAA = 0;
  let sumBB = 0;
  let sumAB = 0;
  for (let y = bounds.minY; y <= bounds.maxY; y += stride) {
    for (let x = bounds.minX; x <= bounds.maxX; x += stride) {
      if (!mask[y * width + x]) continue;
      const bx = x + dx;
      const by = y + dy;
      if (bx < 0 || by < 0 || bx >= width || by >= height) continue;
      const av = a[y * width + x];
      const bv = b[by * width + bx];
      count += 1;
      sumA += av;
      sumB += bv;
      sumAA += av * av;
      sumBB += bv * bv;
      sumAB += av * bv;
    }
  }
  if (count < 40) return -1;
  const meanA = sumA / count;
  const meanB = sumB / count;
  const varA = sumAA - count * meanA * meanA;
  const varB = sumBB - count * meanB * meanB;
  if (varA <= 1e-6 || varB <= 1e-6) return 0;
  return (sumAB - count * meanA * meanB) / Math.sqrt(varA * varB);
}

/** Find the translation with the best appearance correlation over the masked
 * layer. This is the safety net for textured backgrounds that can outvote a
 * small object in sparse point matching. */
function templateTranslation(previous, following, maskInfo) {
  const { minX, minY, maxX, maxY } = maskInfo.bounds;
  const layerWidth = maxX - minX + 1;
  const layerHeight = maxY - minY + 1;
  const radius = clamp(Math.round(Math.max(layerWidth, layerHeight) * 0.65), 12, 96);
  const step = Math.max(3, Math.round(radius / 10));
  let best = { dx: 0, dy: 0, score: -2 };
  for (let dy = -radius; dy <= radius; dy += step) {
    for (let dx = -radius; dx <= radius; dx += step) {
      const score = maskedCorrelation(previous.gray, following.gray, previous.width, previous.height, maskInfo, dx, dy);
      if (score > best.score) best = { dx, dy, score };
    }
  }
  const coarse = { ...best };
  for (let dy = coarse.dy - step; dy <= coarse.dy + step; dy++) {
    for (let dx = coarse.dx - step; dx <= coarse.dx + step; dx++) {
      const score = maskedCorrelation(previous.gray, following.gray, previous.width, previous.height, maskInfo, dx, dy, 1);
      if (score > best.score) best = { dx, dy, score };
    }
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
  const maskInfo = rasterizeMask(layer, previous.width, previous.height, previous.scale, previous.scaleY);
  const template = maskInfo ? templateTranslation(previous, following, maskInfo) : null;
  const points = samplePoints(layer, previous.originalWidth, previous.originalHeight)
    .map(([x, y]) => [x * previous.scale, y * previous.scaleY]);
  const hasGoodTemplate = Boolean(template && template.score >= TEMPLATE_GATE);
  if (points.length < MIN_PAIRS && !hasGoodTemplate) return { tracked: false, reason: "empty-mask", score: 0, template: template?.score ?? null };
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
  if (!robust && !hasGoodTemplate) {
    return {
      tracked: false,
      reason: "photometric",
      score: 0,
      points: points.length,
      pairs: pairs.length,
      bestScore: Number(bestScore.toFixed(3)),
      template: template ? Number(template.score.toFixed(3)) : null,
    };
  }
  const scale = previous.scale;
  let workTransform;
  if (hasGoodTemplate) {
    const centerX = (maskInfo.bounds.minX + maskInfo.bounds.maxX) / 2;
    const centerY = (maskInfo.bounds.minY + maskInfo.bounds.maxY) / 2;
    const diagonal = Math.hypot(maskInfo.bounds.maxX - maskInfo.bounds.minX + 1, maskInfo.bounds.maxY - maskInfo.bounds.minY + 1);
    if (robust) {
      const [affineX, affineY] = applyTransform([centerX, centerY], robust.transform);
      const templateX = centerX + template.dx;
      const templateY = centerY + template.dy;
      const shift = Math.hypot(templateX - affineX, templateY - affineY);
      workTransform = shift > Math.max(24, diagonal * 0.9)
        ? { a: 1, b: 0, tx: template.dx, ty: template.dy, scale: 1, angle: 0 }
        : {
            ...robust.transform,
            tx: robust.transform.tx + (templateX - affineX),
            ty: robust.transform.ty + (templateY - affineY),
          };
    } else {
      workTransform = { a: 1, b: 0, tx: template.dx, ty: template.dy, scale: 1, angle: 0 };
    }
  } else {
    workTransform = robust.transform;
  }
  const transform = {
    a: workTransform.a,
    b: workTransform.b,
    tx: workTransform.tx / scale,
    ty: workTransform.ty / previous.scaleY,
    scale: workTransform.scale,
    angle: workTransform.angle,
  };
  const updated = applySimilarityToLayer(layer, transform);
  const averageScore = robust
    ? robust.inliers.reduce((sum, pair) => sum + pair.score, 0) / robust.inliers.length
    : 0;
  const inlierRatio = robust ? robust.inliers.length / pairCount(pairs) : 0;
  const confidence = clamp(0.3 + 0.35 * inlierRatio + 0.35 * clamp(template?.score ?? 0, 0, 1), 0, 1);
  return {
    tracked: true,
    layer: updated,
    hintLayer: structuredClone(updated),
    confidence: Number(confidence.toFixed(4)),
    score: Number(inlierRatio.toFixed(4)),
    correlation: Number((template?.score ?? averageScore).toFixed(4)),
    mode: robust ? "browser-affine" : "browser-template",
    pairs: pairs.length,
    inliers: robust?.inliers.length ?? 0,
    template: template ? Number(template.score.toFixed(3)) : null,
  };
}

function pairCount(pairs) {
  return Math.max(1, pairs.length);
}
