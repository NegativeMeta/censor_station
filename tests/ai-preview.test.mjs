import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = ["app", "modules/detection"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");
const stylesSource = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
const toolbarSource = readFileSync(new URL("../src/components/Toolbar.jsx", import.meta.url), "utf8");
const i18nSource = readFileSync(new URL("../public/modules/i18n.js", import.meta.url), "utf8");

test("the AI buttons explain the GPU requirement", () => {
  assert.match(toolbarSource, /data-i18n-title="toolbar\.aiHelp"/);
  assert.equal((i18nSource.match(/"toolbar\.aiHelp":/g) || []).length, 4);
  assert.match(appSource, /analyzeButton\.title = t\("toolbar\.aiHelp"\)/);
  assert.match(appSource, /detectSingleButton\.title = t\("toolbar\.aiHelp"\)/);
});

test("long AI labels wrap inside their buttons", () => {
  assert.match(stylesSource, /#detect-all \.button-label,[\s\S]*?#detect-single \.button-label[\s\S]*?white-space: normal/);
  assert.match(stylesSource, /#detect-all \.button-label[\s\S]*?overflow-wrap: anywhere/);
});

test("analyzed images repaint the canvas with the AI result", () => {
  assert.match(appSource, /const index = state\.current;[\s\S]*?await showFile\(index\)/);
  assert.match(appSource, /targets\.find\(\(index\) => state\.files\[index\]\?\.analyzed\)/);
  assert.match(appSource, /await showFile\(focus\)/);
});
