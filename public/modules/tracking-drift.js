/**
 * Retrospective drift correction for the mask tracker.
 *
 * The per-frame tracker follows the subject but accumulates a small error per
 * frame, so by the time a fresh detection lands the mask is behind. Instead of
 * only snapping that frame, the measured error is spread back over the frames
 * the flow crossed, which is what the mask should have done all along.
 *
 * The guard matters more than the correction: a detection that jumps to another
 * region (a second subject, a cut) must never rewrite good frames, so a plan is
 * only issued when the detection is close to the mask and of a similar size.
 */

export const DRIFT_REACH = 1.2;    // allowed distance as a share of the mask radius
export const DRIFT_AREA_MIN = 0.55; // detection area / mask area, smallest accepted
export const DRIFT_AREA_MAX = 1.8;  // ...and largest

export function polygonCentroid(polygon) {
  if (!polygon?.length) return { x: 0, y: 0 };
  let sumX = 0;
  let sumY = 0;
  for (const [x, y] of polygon) {
    sumX += x;
    sumY += y;
  }
  return { x: sumX / polygon.length, y: sumY / polygon.length };
}

export function polygonArea(polygon) {
  if (!polygon?.length || polygon.length < 3) return 0;
  let total = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const [x1, y1] = polygon[index];
    const [x2, y2] = polygon[(index + 1) % polygon.length];
    total += x1 * y2 - x2 * y1;
  }
  return Math.abs(total) / 2;
}

/**
 * How far the mask has to travel on the detection frame, or null when the
 * detection cannot be trusted to rewrite earlier frames.
 */
export function planDriftCorrection(detectionPolygon, trackedPolygon) {
  const detectionArea = polygonArea(detectionPolygon);
  const trackedArea = polygonArea(trackedPolygon);
  if (detectionArea < 1 || trackedArea < 1) return null;
  const ratio = detectionArea / trackedArea;
  if (ratio < DRIFT_AREA_MIN || ratio > DRIFT_AREA_MAX) return null;
  const detectionCentre = polygonCentroid(detectionPolygon);
  const trackedCentre = polygonCentroid(trackedPolygon);
  const dx = detectionCentre.x - trackedCentre.x;
  const dy = detectionCentre.y - trackedCentre.y;
  const distance = Math.hypot(dx, dy);
  const radius = Math.max(Math.sqrt(detectionArea), Math.sqrt(trackedArea));
  if (distance > DRIFT_REACH * radius) return null;
  return { dx, dy, scale: Math.sqrt(ratio), distance, ratio };
}

/**
 * The polygon as it should have been `fraction` of the way to the detection.
 */
export function shiftPolygon(polygon, plan, fraction) {
  if (!plan || !polygon?.length) return polygon;
  const amount = Math.max(0, Math.min(1, fraction));
  if (amount <= 0) return polygon;
  const centre = polygonCentroid(polygon);
  const scale = 1 + (plan.scale - 1) * amount;
  const dx = plan.dx * amount;
  const dy = plan.dy * amount;
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01 && Math.abs(scale - 1) < 1e-4) return polygon;
  return polygon.map(([x, y]) => [
    centre.x + (x - centre.x) * scale + dx,
    centre.y + (y - centre.y) * scale + dy,
  ]);
}
