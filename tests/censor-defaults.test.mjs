import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

test("censor type defaults can be edited before a layer exists", () => {
  assert.match(appSource, /function styleDefaults\(mode = state\.defaultMode\)/);
  assert.match(appSource, /function applyStyleDefaults\(box, mode = state\.defaultMode\)/);
  assert.match(appSource, /const box = currentFile\(\)\?\.detections\[state\.selected\];\s*const value = input instanceof HTMLSelectElement/);
  assert.match(appSource, /state\.styles\[mode\]\[key\] = value/);
  assert.match(appSource, /renderAdvancedSettings\(box\)/);
});

test("censor type defaults are stored and restored with the settings", () => {
  assert.match(appSource, /styles: state\.styles/);
  assert.match(appSource, /state\.styles = settings\.styles/);
  assert.match(appSource, /createManualLayer\(item\) \{\s*item\.detections\.push\(inheritGlobalSettings\(applyStyleDefaults/);
});
