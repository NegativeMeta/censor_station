import test from "node:test";
import vm from "node:vm";
import { normalizeSettings } from "../public/modules/settings.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { distanceToPolygon, pointInPolygon } from "../public/modules/geometry.js";

const appSource = ["app", "modules/editor"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");

const square = [[10, 10], [50, 10], [50, 50], [10, 50]];

test("point-in-polygon detects inside and outside points", () => {
  assert.equal(pointInPolygon(square, 30, 30), true);
  assert.equal(pointInPolygon(square, 5, 30), false);
  assert.equal(pointInPolygon(square, 80, 80), false);
  assert.equal(distanceToPolygon(square, 55, 30), 5);
});

test("pointer down selects the layer under the click before brushing", () => {
  assert.match(appSource, /function layerAtPoint\(item, x, y\)/);
  assert.match(appSource, /for \(let index = detections\.length - 1; index >= 0; index--\)/);
  assert.match(appSource, /const hit = layerAtPoint\(item, pointX, pointY\);\s*\n\s*if \(hit >= 0 && hit !== state\.selected\) \{\s*\n\s*state\.selected = hit;\s*\n\s*renderLayers\(\);/);
  assert.match(appSource, /state\.brush = \{ mode: event\.button === 2 \? "erase" : "add", boxIndex: state\.selected/);
});

test("erase edits only hide the point when they cover it", () => {
  assert.match(appSource, /inside = edit\.mode !== "erase"/);
  assert.match(appSource, /if \(Math\.hypot\(edit\.x - x, edit\.y - y\) > edit\.radius\) continue;/);
  assert.match(appSource, /inside = distanceToPolygon\(polygon, x, y\) <= box\.padding/);
});

test("global mask margin expands polygons and paint without changing erasers or the original", () => {
  const context = {};
  vm.runInNewContext(appSource.slice(appSource.indexOf("function withGlobalMaskPadding"), appSource.indexOf("function createCensoredLayer")), context);
  const box = { padding: 8, brushEdits: [{ mode: "add", radius: 5 }, { mode: "erase", radius: 4 }] };
  const expanded = context.withGlobalMaskPadding(box, 3);
  assert.equal(expanded.padding, 11);
  assert.equal(expanded.brushEdits[0].radius, 8);
  assert.equal(expanded.brushEdits[1].radius, 4);
  assert.equal(context.withGlobalMaskPadding(box, 0), box);
  assert.equal(box.padding, 8);
  assert.equal(box.brushEdits[0].radius, 5);
  assert.equal(normalizeSettings().globalMaskPadding, 0);
  assert.equal(normalizeSettings({ globalMaskPadding: 9 }).globalMaskPadding, 9);
});
