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
