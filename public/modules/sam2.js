/**
 * SAM 2 propagation in chunks.
 *
 * The predictor needs a sequence, not a pair of frames, and the app holds the
 * frames in memory: each request carries a chunk of frames as JPEG data URLs
 * plus the outline of its first frame. Every chunk starts on a frame whose
 * outline is already known, so a boundary can never restart the subject from
 * scratch.
 */

export const SAM2_CHUNK = 16;

/**
 * @param paths      ordered lists of frames to cover (one per direction)
 * @param seed       layer whose polygon seeds the first chunk
 * @param item       frame the seed belongs to
 * @param encodeFrame async (frame) => {dataUrl, width, height, scale}
 * @param post       async (body) => {polygons: {index: [[x, y], ...]}}
 * @returns Map of frame index to polygon, in the app's coordinates
 */
export async function propagateWithSam2({
  paths,
  seed,
  item,
  encodeFrame,
  post,
  chunkSize = SAM2_CHUNK,
  onProgress,
  isCancelled,
}) {
  const layers = new Map();
  const cancelled = () => Boolean(isCancelled?.());

  for (const path of paths) {
    if (!path?.length) continue;
    let carry = { frame: item, polygon: seed.polygon };
    let position = 0;
    while (position < path.length) {
      if (cancelled()) return layers;
      const chunk = [carry.frame, ...path.slice(position, position + chunkSize)];
      const encoded = [];
      let meta = null;
      for (const frame of chunk) {
        if (cancelled()) return layers;
        const shot = await encodeFrame(frame);
        encoded.push(shot.dataUrl);
        meta = shot;
      }
      const result = await post({
        frames: encoded,
        // Backward propagation walks descending indices, so the request names
        // the frame of every slot instead of assuming they go up from a start.
        frameIndices: chunk.map((frame) => frame.frameIndex),
        seedFrame: 0,
        seedPolygon: carry.polygon.map(([x, y]) => [x * meta.scale, y * meta.scale]),
        width: meta.width,
        height: meta.height,
      });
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
      if (!advanced || !lastPolygon) break;
      carry = { frame: last, polygon: lastPolygon };
      position += chunkSize;
      onProgress?.(layers.size);
    }
  }

  return layers;
}
