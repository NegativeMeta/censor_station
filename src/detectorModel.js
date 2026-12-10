/**
 * Everything that ties the app to one specific detector lives here.
 *
 * Swapping models should be an edit to this file and nothing else: the rest of
 * the app asks for candidates and never looks at a tensor layout. Two export
 * conventions are handled, picked from the output shape:
 *
 *   nms-free  YOLO26-seg (the current model)
 *             output0 [1, 300, 38] = x1 y1 x2 y2 score class + 32 coeffs
 *             Already deduplicated, so no NMS is needed per frame.
 *
 *   classic   YOLO11-seg (e.g. ntd11 v5)
 *             output0 [1, 4 + classes + 32, anchors] = cx cy w h + scores + coeffs
 *             Overlapping anchors; the caller's NMS collapses them.
 *
 * To change model: update MODEL_URL, MODEL_INPUT_SIZE and CLASS_NAMES (same
 * order the model exports). If the new export uses another convention, add a
 * branch to candidates() — that is the only place that knows the format.
 */

export const MODEL_INPUT_SIZE = 1280;
export const MASK_SIZE = 320;
export const MASK_CHANNELS = 32;
export const MASK_CONTEXT_CELLS = 2;

export const MODEL_URL =
  "https://huggingface.co/negativemeta/censor-station-web-model/resolve/main/nsfw-anime-xl-x1280.onnx";

/** Class order as exported by the model. */
export const CLASS_NAMES = ["anus", "nipple", "penis", "vagina", "female face", "male face", "pubic hair"];

const NMS_FREE_ROW = 6 + MASK_CHANNELS;

function normalize(value) {
  return String(value || "").trim().toLowerCase().replaceAll("_", "-").replace(/\s+/g, " ");
}

function allowedClasses(classes) {
  const list = Array.isArray(classes) ? classes : String(classes || "").split(",");
  const allowed = new Set();
  for (const entry of list) {
    const name = normalize(entry);
    if (name) allowed.add(name);
  }
  return allowed;
}

function outputs0(outputs) {
  return outputs?.output0 || outputs?.[0];
}

function outputs1(outputs) {
  return outputs?.output1 || outputs?.[1];
}

/**
 * Uniform detections out of either export convention.
 * Boxes come back as corners [x1, y1, x2, y2] in model input pixels.
 */
export function candidates(outputs, threshold = 0, classes = null, { coefficients = true } = {}) {
  const rows = outputs0(outputs);
  if (!rows?.data) throw new Error("El modelo ONNX no devolvió las salidas esperadas.");
  const dims = rows.dims || [];
  const data = rows.data;
  const allowed = allowedClasses(classes);
  const found = [];

  const push = (score, classId, box, readCoefficients) => {
    if (!Number.isFinite(score) || score < threshold) return;
    const className = CLASS_NAMES[classId] || `class-${classId}`;
    if (allowed.size && !allowed.has(normalize(className))) return;
    found.push({
      score,
      classId,
      className,
      box,
      coefficients: coefficients ? readCoefficients() : null,
    });
  };

  // [1, rows, rowSize] — one candidate per row, score and class already chosen.
  if (dims.length === 3 && dims[2] === NMS_FREE_ROW) {
    const count = dims[1];
    for (let index = 0; index < count; index += 1) {
      const offset = index * NMS_FREE_ROW;
      push(
        Number(data[offset + 4]),
        Math.round(data[offset + 5]),
        [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]],
        () => data.slice(offset + 6, offset + NMS_FREE_ROW),
      );
    }
    return found;
  }

  // [1, 4 + classes + coeffs, anchors] — pick the best class per anchor.
  if (dims.length === 3 && dims[1] > MASK_CHANNELS) {
    const channels = dims[1];
    const anchors = dims[2];
    const classCount = channels - 4 - MASK_CHANNELS;
    for (let anchor = 0; anchor < anchors; anchor += 1) {
      let bestClass = 0;
      let bestScore = -Infinity;
      for (let classId = 0; classId < classCount; classId += 1) {
        const score = data[(4 + classId) * anchors + anchor];
        if (score > bestScore) {
          bestScore = score;
          bestClass = classId;
        }
      }
      const cx = data[anchor];
      const cy = data[anchors + anchor];
      const width = data[2 * anchors + anchor];
      const height = data[3 * anchors + anchor];
      push(
        bestScore,
        bestClass,
        [cx - width / 2, cy - height / 2, cx + width / 2, cy + height / 2],
        () => {
          const values = new Float32Array(MASK_CHANNELS);
          for (let channel = 0; channel < MASK_CHANNELS; channel += 1) {
            values[channel] = data[(4 + classCount + channel) * anchors + anchor];
          }
          return values;
        },
      );
    }
    return found;
  }

  throw new Error(`Formato de salida no reconocido: [${dims.join(", ")}].`);
}

/** Prototype planes for the mask decoder, or null when the model has none. */
export function prototypes(outputs) {
  return outputs1(outputs)?.data || null;
}
