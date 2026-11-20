import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

test("layer rows are reused instead of rebuilt", () => {
  assert.match(appSource, /const layerRows = new WeakMap\(\)/);
  assert.match(appSource, /function createLayerRow\(\)/);
  assert.match(appSource, /function updateLayerRow\(node, box, index\)/);
  assert.match(appSource, /list\.replaceChildren\(fragment\)/);
  assert.doesNotMatch(appSource, /list\.innerHTML = item\.detections\.map/);
});

test("brush paints are coalesced into one animation frame", () => {
  assert.match(appSource, /function requestRender\(flags = \{\}\)/);
  assert.match(appSource, /if \(pendingRender\.frame\) return/);
  assert.match(appSource, /function flushRender\(\)/);
  assert.match(appSource, /requestRender\(\{ canvas: true \}\)/);
  assert.match(appSource, /function brushAt\(x, y\) \{ brushLine\(x, y, true\); flushRender\(\); \}/);
});

test("the reused row keeps its selection and visibility handlers", () => {
  assert.match(appSource, /node\._select\.dataset\.layerSelect = String\(index\)/);
  assert.match(appSource, /node\._visibility\.dataset\.layerVisibility = String\(index\)/);
  assert.match(appSource, /node\._select\.addEventListener\("click"/);
  assert.match(appSource, /node\._visibility\.addEventListener\("click"/);
});
