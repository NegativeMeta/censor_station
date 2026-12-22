import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { polygonBounds, renderPolygon } from "../public/modules/geometry.js";

const source = ["app", "modules/editor"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");
const functionSource = (name) => {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `${name} must remain a named function`);
  let depth = 0;
  let bodyStarted = false;
  for (let index = start; index < source.length; index++) {
    if (source[index] === "{") { depth += 1; bodyStarted = true; }
    if (source[index] === "}") {
      depth -= 1;
      if (bodyStarted && depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`Could not extract ${name}`);
};

const sandbox = { polygonBounds, renderPolygon };
vm.createContext(sandbox);
vm.runInContext([
  functionSource("paintBounds"),
  "globalThis.paintBounds = paintBounds;",
].join("\n"), sandbox);

const originalPolygon = [[10, 10], [70, 10], [70, 70], [42, 42], [10, 70]];
const box = {
  source: "auto",
  maskInset: 4,
  polygon: originalPolygon,
};

assert.deepEqual(
  JSON.parse(JSON.stringify(sandbox.renderPolygon(box))),
  originalPolygon,
  "Automatic masks must retain the detector contour: no geometric inset pre-transform."
);
assert.deepEqual(
  JSON.parse(JSON.stringify(sandbox.polygonBounds(originalPolygon))),
  { x: 10, y: 10, w: 60, h: 60 },
  "Full layers derive their working rect from the polygon bounds."
);
assert.deepEqual(
  JSON.parse(JSON.stringify(sandbox.paintBounds({ polygon: [], brushEdits: [{ mode: "add", x: 100, y: 100, radius: 10 }] }))),
  { x: 90, y: 90, w: 20, h: 20 },
  "Brush-only layers size their pattern to the painted stroke, not the whole image."
);
assert.equal(
  sandbox.paintBounds({ polygon: [], brushEdits: [] }),
  null,
  "Empty layers have no pattern rect."
);
assert.equal(source.includes("quadraticCurveTo"), false, "Mask contours must not be rounded with Bézier curves.");
