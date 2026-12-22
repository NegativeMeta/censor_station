import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = ["app", "modules/editor"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");
const layersSource = readFileSync(new URL("../public/modules/layers.js", import.meta.url), "utf8");

test("layer rows are reused instead of rebuilt", () => {
  assert.match(layersSource, /const rows = new WeakMap\(\)/);
  assert.match(layersSource, /function createRow\(\)/);
  assert.match(layersSource, /function updateRow\(node, box, index\)/);
  assert.match(layersSource, /list\.replaceChildren\(fragment\)/);
  assert.doesNotMatch(layersSource, /list\.innerHTML = item\.detections\.map/);
  assert.match(appSource, /createLayerView/);
});

test("brush paints are coalesced into one animation frame", () => {
  assert.match(appSource, /function requestRender\(flags = \{\}\)/);
  assert.match(appSource, /if \(pendingRender\.frame\) return/);
  assert.match(appSource, /function flushRender\(\)/);
  assert.match(appSource, /requestRender\(\{ canvas: true \}\)/);
  assert.match(appSource, /function brushAt\(x, y\) \{ brushLine\(x, y, true\); flushRender\(\); \}/);
});

test("the reused row keeps its selection and visibility handlers", () => {
  assert.match(layersSource, /node\._select\.dataset\.layerSelect = String\(index\)/);
  assert.match(layersSource, /node\._visibility\.dataset\.layerVisibility = String\(index\)/);
  assert.match(layersSource, /node\._select\.addEventListener\("click"/);
  assert.match(layersSource, /node\._visibility\.addEventListener\("click"/);
});
