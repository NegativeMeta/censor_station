import { polygonBounds } from "./geometry.js";

// A new detector pass owns only the automatic layers nobody has edited.
export function mergeDetections(previous, detected) {
  const keep = previous.filter(box => box.source !== "auto" || box.trackingId ||
    box.trackKey || box.editedByUser || box.visible === false || box.brushEdits?.length);
  const fresh = detected.filter(box => {
    const a = polygonBounds(box.polygon);
    if (!a) return true;
    return !keep.some(old => {
      if (old.class !== box.class || old.source !== "auto") return false;
      const b = polygonBounds(old.polygon);
      if (!b) return false;
      const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      return w > 0 && h > 0 && w * h >= 0.65 * (a.w * a.h + b.w * b.h - w * h);
    });
  });
  return [...fresh, ...keep];
}

export function exportWarnings(files, gifIds) {
  return files.filter(frame => frame.kind === "gif-frame" && gifIds.has(frame.gifId) &&
    (frame.trackingLost || !frame.detections.some(box => box.visible !== false &&
      ((!box.manualBlank && box.polygon?.length >= 3) || box.brushEdits?.some(edit => edit.mode === "add")))));
}
