import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { distanceToPolygon, pointInPolygon } from "../public/modules/geometry.js";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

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
