export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function tracePolygon(target, polygon) {
  target.beginPath();
  polygon.forEach(([x, y], index) => index ? target.lineTo(x, y) : target.moveTo(x, y));
  target.closePath();
}

export function renderPolygon(box) {
  return box.polygon || [];
}

export function pointInPolygon(polygon, x, y) {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const [xi, yi] = polygon[index];
    const [xj, yj] = polygon[previous];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distanceToSegment(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  const amount = lengthSquared ? clamp(((x - x1) * dx + (y - y1) * dy) / lengthSquared, 0, 1) : 0;
  return Math.hypot(x - (x1 + dx * amount), y - (y1 + dy * amount));
}

export function distanceToPolygon(polygon, x, y) {
  let shortest = Infinity;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const [xi, yi] = polygon[index];
    const [xj, yj] = polygon[previous];
    shortest = Math.min(shortest, distanceToSegment(x, y, xj, yj, xi, yi));
  }
  return shortest;
}

/** Mean of the vertices: good enough to ask "where is this shape?" */
export function polygonCenter(polygon) {
  if (!polygon?.length) return null;
  let x = 0, y = 0;
  for (const [px, py] of polygon) { x += px; y += py; }
  return { x: x / polygon.length, y: y / polygon.length };
}

export function polygonBounds(polygon) {
  if (!polygon?.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [x, y] of polygon) {
    if (x < x1) x1 = x;
    if (y < y1) y1 = y;
    if (x > x2) x2 = x;
    if (y > y2) y2 = y;
  }
  if (!Number.isFinite(x1)) return null;
  return { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
}

export function polygonArea(polygon) {
  // Shoelace: the area a polygon encloses, in pixels.
  let total = 0;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    total += polygon[previous][0] * polygon[index][1] - polygon[index][0] * polygon[previous][1];
  }
  return Math.abs(total) / 2;
}

/**
 * True when the shape sits where an analyzed detection of its class says the
 * object is. Nothing to compare against means "cannot tell", so it stays true:
 * the checks based on the mask itself already ran.
 */
export function centerWithinDetections(polygon, detections, className = "") {
  const raw = String(className || "").toUpperCase();
  // A painted seed has no class of its own: any detection is a fair reference.
  const name = raw === "MANUAL" ? "" : raw;
  const same = (detections || []).filter((box) => box?.polygon?.length >= 3 && box.visible !== false && !box.trackingId && box.source !== "manual"
    && (!name || String(box.class || "").toUpperCase() === name));
  if (!same.length) return true;
  const center = polygonCenter(polygon);
  if (!center) return true;
  return same.some((box) => {
    const bounds = polygonBounds(box.polygon);
    if (!bounds) return false;
    const padX = bounds.w * 0.2;
    const padY = bounds.h * 0.2;
    return center.x >= bounds.x - padX && center.x <= bounds.x + bounds.w + padX
      && center.y >= bounds.y - padY && center.y <= bounds.y + bounds.h + padY;
  });
}
