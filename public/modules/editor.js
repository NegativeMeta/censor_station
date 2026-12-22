import { state } from "./store.js";
import { polygonBounds, centerWithinDetections, renderPolygon, tracePolygon } from "./geometry.js";
import { advancedValue, drawAdvancedPixelate, drawSquareBar, pixelBlockSize } from "./effects.js";

export function createEditor({
  writableFolder, loadImage, flushSettingsProcessing, mimeFromName, downloadBlob
}) {
  /**
   * The analyzed frame already says where this class of object is. A mask that
   * drifted elsewhere (a leg next to it, say) has its centre outside every
   * detection of that class, which no area or overlap check can tell.
   */
  function maskAgreesWithDetections(polygon, target, className) {
    return centerWithinDetections(polygon, target?.detections, className);
  }

  function paintBounds(box) {
    const base = polygonBounds(box.polygon);
    let x1 = base ? base.x : Infinity, y1 = base ? base.y : Infinity;
    let x2 = base ? base.x + base.w : -Infinity, y2 = base ? base.y + base.h : -Infinity;
    for (const edit of box.brushEdits || []) {
      if (edit.mode === "erase") continue;
      const radius = edit.radius || 0;
      x1 = Math.min(x1, edit.x - radius); y1 = Math.min(y1, edit.y - radius);
      x2 = Math.max(x2, edit.x + radius); y2 = Math.max(y2, edit.y + radius);
    }
    if (!Number.isFinite(x1)) return null;
    return { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
  }

  function createEffectLayer(image, box, width, height) {
    const effect = document.createElement("canvas");
    effect.width = width;
    effect.height = height;
    const effectCtx = effect.getContext("2d");
    const scaleX = width / Math.max(1, image.naturalWidth);
    const scaleY = height / Math.max(1, image.naturalHeight);
    const bounds = paintBounds(box);
    if ((box.mode === "lines" || box.mode === "black") && !bounds) return effect;
    const safe = bounds || { x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight };
    const boxY = safe.y * scaleY;
    const boxH = safe.h * scaleY;

    if (box.mode === "lines" || box.mode === "black") {
      effectCtx.globalAlpha = 1;
      effectCtx.fillStyle = "#000000";
      const lineCount = box.mode === "lines" ? advancedValue(box, "lineCount", 6) : 1;
      const thickness = Math.max(2, boxH * (box.mode === "lines" ? advancedValue(box, "lineThickness", 8) / 100 : .14));
      const angle = (box.mode === "lines" ? advancedValue(box, "lineAngle", -10) : -10) * Math.PI / 180;
      const paintBar = (y) => {
        const halfLength = width / 2 + thickness;
        drawSquareBar(effectCtx, width / 2 - Math.cos(angle) * halfLength, y - Math.sin(angle) * halfLength, width / 2 + Math.cos(angle) * halfLength, y + Math.sin(angle) * halfLength, thickness);
      };
      if (lineCount === 1) {
        paintBar(boxY + boxH * .5);
        return effect;
      }
      // Tile the same rhythm beyond the painted bounds so brush additions reveal lines too.
      const pad = Number(box.padding || 0);
      const topY = safe.y - pad, bottomY = safe.y + safe.h + pad;
      const spacing = boxH * .76 / (lineCount - 1);
      const firstY = boxY + boxH * .12;
      // Untouched layers keep the exact legacy bars; only edited/extended masks tile further.
      const extended = pad > 0 || (box.brushEdits || []).some((edit) => edit.mode !== "erase");
      const firstIndex = extended ? Math.ceil((topY * scaleY - firstY) / spacing) : 0;
      const lastIndex = extended ? Math.floor((bottomY * scaleY - firstY) / spacing) : lineCount - 1;
      for (let index = firstIndex; index <= lastIndex; index++) paintBar(firstY + spacing * index);
      return effect;
    }

    if (box.mode === "white") {
      effectCtx.fillStyle = "#f3f4f5";
      effectCtx.fillRect(0, 0, width, height);
      return effect;
    }

    const renderScale = (scaleX + scaleY) / 2;
    const block = box.mode === "pixelate" ? pixelBlockSize(box, renderScale) : 1;
    const source = document.createElement("canvas");
    source.width = Math.max(1, Math.round(width / block));
    source.height = Math.max(1, Math.round(height / block));
    source.getContext("2d").drawImage(image, 0, 0, image.naturalWidth, image.naturalHeight, 0, 0, source.width, source.height);
    if (box.mode === "pixelate") drawAdvancedPixelate(effectCtx, source, width, height, block, box);
    else {
      if (box.mode === "blur") {
        const radius = advancedValue(box, "blurRadius", 10) * advancedValue(box, "blurPasses", 1) * renderScale;
        effectCtx.filter = `blur(${Math.max(1, radius)}px)`;
      }
      effectCtx.imageSmoothingEnabled = true;
      effectCtx.drawImage(source, 0, 0, source.width, source.height, 0, 0, width, height);
    }
    effectCtx.filter = "none";
    return effect;
  }

  function createMaskCanvas(box, width, height, scale, offsetX = 0, offsetY = 0) {
    const mask = document.createElement("canvas");
    mask.width = Math.max(1, Math.round(width));
    mask.height = Math.max(1, Math.round(height));
    const maskCtx = mask.getContext("2d");
    const local = (pointX, pointY) => [pointX * scale - offsetX, pointY * scale - offsetY];
    const polygon = renderPolygon(box).map(([pointX, pointY]) => local(pointX, pointY));
    const paintMaskShape = (target) => {
      if (polygon.length < 3) return;
      target.fillStyle = "#fff";
      tracePolygon(target, polygon);
      const inset = Number(box.padding || 0) * scale;
      if (inset > 0) {
        target.lineJoin = "round";
        target.lineWidth = inset * 2;
        target.stroke();
      }
      target.fill();
    };
    if (!box.manualBlank) {
      paintMaskShape(maskCtx);
    }

    for (const edit of box.brushEdits || []) {
      const [pointX, pointY] = local(edit.x, edit.y);
      maskCtx.globalCompositeOperation = edit.mode === "erase" ? "destination-out" : "source-over";
      maskCtx.fillStyle = edit.mode === "erase" ? "#000" : "#fff";
      maskCtx.beginPath();
      maskCtx.arc(pointX, pointY, Math.max(1, edit.radius * scale), 0, Math.PI * 2);
      maskCtx.fill();
    }
    maskCtx.globalCompositeOperation = "source-over";
    return mask;
  }
  async function createCensoredOutput(item) {
    flushSettingsProcessing();
    await loadImage(item);
    const output = document.createElement("canvas"); output.width = item.image.naturalWidth; output.height = item.image.naturalHeight; const outputCtx = output.getContext("2d"); outputCtx.drawImage(item.image, 0, 0);
    for (const box of item.detections) if (box.visible !== false) renderSavedBox(outputCtx, item.image, box);
    if (item.kind === "gif-frame") {
      const blob = await new Promise((resolve) => output.toBlob(resolve, "image/png"));
      const name = `${item.gifName.replace(/\.[^.]+$/, "")}_f${String(item.frameIndex).padStart(4, "0")}_censored.png`;
      return { blob, name };
    }
    const blob = await new Promise((resolve) => output.toBlob(resolve, mimeFromName(item.name) || "image/jpeg", .95));
    const name = `${item.name.replace(/(\.[^.]+)?$/, "")}_censored${item.name.match(/\.[^.]+$/)?.[0] || ".jpg"}`;
    return { blob, name };
  }

  async function saveItem(item) {
    const { blob, name } = await createCensoredOutput(item);
    if (writableFolder(state.outputHandle) || writableFolder(state.inputHandle)) {
      const directory = state.outputHandle || await state.inputHandle.getDirectoryHandle("censored", { create: true });
      const handle = await directory.getFileHandle(name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
    } else downloadBlob(blob, name);
  }

  // Apply only for display, hit testing and export. Tracking always sees the original mask.
  function withGlobalMaskPadding(box, extra) {
    if (!extra) return box;
    return {
      ...box,
      padding: Number(box.padding || 0) + extra,
      brushEdits: (box.brushEdits || []).map(edit =>
        edit.mode === "erase" ? edit : { ...edit, radius: edit.radius + extra }),
    };
  }

  function createCensoredLayer(image, box, width, height) {
    box = withGlobalMaskPadding(box, state.globalMaskPadding);
    const scale = width / image.naturalWidth;
    const mask = createMaskCanvas(box, width, height, scale);
    if (box.mode === "glow-white") {
      const effect = document.createElement("canvas");
      effect.width = width;
      effect.height = height;
      const target = effect.getContext("2d");
      // Use the finished mask, including brush additions and erasures.
      // White source-in also normalizes the RGB of the erased mask edges.
      const maskCtx = mask.getContext("2d");
      maskCtx.globalCompositeOperation = "source-in";
      maskCtx.fillStyle = "#fff";
      maskCtx.fillRect(0, 0, width, height);
      const radius = advancedValue(box, "glowRadius", 20) * scale;
      target.globalAlpha = advancedValue(box, "glowStrength", 100) / 100;
      target.filter = `blur(${radius}px)`;
      target.drawImage(mask, 0, 0);
      target.drawImage(mask, 0, 0);
      target.filter = `blur(${radius * .4}px)`;
      target.drawImage(mask, 0, 0);
      target.filter = "none";
      // Restore a fully opaque core after drawing the exterior halo.
      target.globalAlpha = 1;
      target.drawImage(mask, 0, 0);
      return effect;
    }
    const effect = createEffectLayer(image, box, width, height);
    const effectCtx = effect.getContext("2d");
    effectCtx.globalCompositeOperation = "destination-in";
    effectCtx.drawImage(mask, 0, 0);
    return effect;
  }

  function renderSavedBox(outputCtx, image, box) {
    outputCtx.drawImage(createCensoredLayer(image, box, image.naturalWidth, image.naturalHeight), 0, 0);
  }

  return { maskAgreesWithDetections, paintBounds, createMaskCanvas, createCensoredOutput,
  saveItem, withGlobalMaskPadding, createCensoredLayer };
}
