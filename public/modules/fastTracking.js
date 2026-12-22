// Keep only two small frames in memory, even for long clips.
export function createFrameReader(image) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return (frame) => {
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(frame, 0, 0, width, height);
    return {
      width, height, sx: width / frame.naturalWidth, sy: height / frame.naturalHeight,
      data: ctx.getImageData(0, 0, width, height).data,
    };
  };
}

// Match a sparse patch around the mask, including a narrow border so a
// solid-colour subject can be tracked by its edges.
export function trackFast(previous, next, layer, bounds) {
  const lost = { tracked: false, reason: "no-mask" };
  if (!bounds) return lost;
  const { width, height, data, sx, sy } = previous;
  const w = bounds.w * sx, h = bounds.h * sy;
  const pad = Math.max(2, Math.round(Math.min(w, h) * 0.1));
  const left = Math.max(0, Math.floor(bounds.x * sx) - pad);
  const top = Math.max(0, Math.floor(bounds.y * sy) - pad);
  const right = Math.min(width, Math.ceil(bounds.x * sx + w) + pad);
  const bottom = Math.min(height, Math.ceil(bounds.y * sy + h) + pad);
  const samples = [];
  const mean = [0, 0, 0];
  for (let y = top; y < bottom; y += Math.ceil((bottom - top) / 16)) {
    for (let x = left; x < right; x += Math.ceil((right - left) / 16)) {
      const i = (y * width + x) * 4;
      samples.push(i);
      for (let c = 0; c < 3; c++) mean[c] += data[i + c];
    }
  }
  if (samples.length < 9) return lost;
  const count = samples.length * 3;
  let contrast = 0;
  for (const i of samples) {
    for (let c = 0; c < 3; c++) contrast += Math.abs(data[i + c] - mean[c] / samples.length);
  }
  contrast /= count;
  if (contrast < 4) return lost;

  const radius = Math.min(24, Math.max(8, Math.round(Math.max(w, h) / 2)));
  let best = Infinity, dx = 0, dy = 0;
  const scores = [];
  for (let y = Math.max(-top, -radius); y <= Math.min(height - bottom, radius); y++) {
    for (let x = Math.max(-left, -radius); x <= Math.min(width - right, radius); x++) {
      const offset = (y * width + x) * 4;
      let error = 0;
      for (const i of samples) {
        const j = i + offset;
        error += Math.abs(data[i] - next.data[j]) + Math.abs(data[i + 1] - next.data[j + 1])
          + Math.abs(data[i + 2] - next.data[j + 2]);
      }
      const score = error / count;
      scores.push({ x, y, score });
      if (score < best) {
        best = score;
        dx = x;
        dy = y;
      }
    }
  }
  // Reject scene cuts and competing matches in different locations.
  if (best > Math.min(32, contrast * 0.7)) return lost;
  if (scores.some(({ x, y, score }) =>
    score <= best * 1.1 + 0.5 && Math.hypot(x - dx, y - dy) > 3)) return lost;

  dx /= sx;
  dy /= sy;
  return {
    tracked: true,
    confidence: 1 - best / contrast,
    layer: {
      ...layer,
      polygon: (layer.polygon || []).map(([x, y]) => [x + dx, y + dy]),
      brushEdits: (layer.brushEdits || []).map(edit => ({ ...edit, x: edit.x + dx, y: edit.y + dy })),
    },
  };
}
