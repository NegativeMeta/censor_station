// Each direction starts with the user's seed. Adjacent chunks share one
// already processed frame to verify continuity of the browser memory bank.
export const SAM2_CHUNK = 16;
let nextRunId = 0;

/**
 * @param paths      ordered lists of frames to cover (one per direction)
 * @param seed       layer whose polygon seeds the first chunk
 * @param item       frame the seed belongs to
 * @param encodeFrame async (frame) => {dataUrl, width, height, scale}
 * @param encodeMask  async (layer, meta) => PNG data URL of the seed mask
 * @param post       async (body) => {polygons: {index: [[x, y], ...]}}
 * @param onPrepare  (done, total) => void while frames are encoded
 * @returns Map of frame index to polygon, in the app's coordinates
 */
export async function propagateWithSam2({
  paths,
  seed,
  item,
  encodeFrame,
  encodeMask,
  post,
  chunkSize = SAM2_CHUNK,
  onProgress,
  onPrepare,
  isCancelled,
}) {
  const layers = new Map();
  const cancelled = () => Boolean(isCancelled?.());
  const totalFrames = paths.reduce((count, path) => count + (path?.length || 0), 0);
  let prepared = 0;

  for (const path of paths) {
    if (!path?.length) continue;
    const runId = ++nextRunId;
    let carry = { frame: item, polygon: seed.polygon, layer: seed };
    let position = 0;
    while (position < path.length) {
      if (cancelled()) return layers;
      const chunk = [carry.frame, ...path.slice(position, position + chunkSize)];
      const encoded = [];
      const shots = [];
      let meta = null;
      for (const [slot, frame] of chunk.entries()) {
        if (cancelled()) return layers;
        const shot = slot === 0 && carry.shot ? carry.shot : await encodeFrame(frame);
        encoded.push(shot.image ?? shot.dataUrl);
        shots.push(shot);
        meta = shot;
        if (slot > 0) onPrepare?.(++prepared, totalFrames);
      }
      const body = {
        frames: encoded,
        runId,
        continuation: position > 0,
        isCancelled: cancelled,
        onFrame: (count) => onProgress?.(layers.size + count),
        // Backward propagation walks descending indices, so the request names
        // the frame of every slot instead of assuming they go up from a start.
        frameIndices: chunk.map((frame) => frame.frameIndex),
        seedFrame: 0,
        width: meta.width,
        height: meta.height,
      };
      if (carry.layer && encodeMask) {
        // First chunk: the layer may be painted, so send its rendered mask.
        body.seedMask = await encodeMask(carry.layer, meta);
      } else {
        body.seedPolygon = carry.polygon.map(([x, y]) => [x * meta.scale, y * meta.scale]);
      }
      const result = await post(body, shots);
      const inverse = 1 / meta.scale;
      let advanced = 0;
      for (const [key, polygon] of Object.entries(result?.polygons || {})) {
        const frameIndex = Number(key);
        if (frameIndex === carry.frame.frameIndex || !polygon?.length) continue;
        layers.set(frameIndex, polygon.map(([x, y]) => [x * inverse, y * inverse]));
        advanced += 1;
      }
      const last = chunk[chunk.length - 1];
      const lastPolygon = layers.get(last.frameIndex);
      // Nothing usable came back: stop instead of chaining an empty seed.
      if (!advanced || !lastPolygon || result.stop || result.stoppedAt != null) return layers;
      carry = { frame: last, polygon: lastPolygon, shot: shots.at(-1) };
      position += chunkSize;
      onProgress?.(layers.size);
    }
  }

  return layers;
}
