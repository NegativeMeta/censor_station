import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = ["app", "modules/history", "modules/tracking"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");
const queueModuleSource = readFileSync(new URL("../public/modules/queue.js", import.meta.url), "utf8");
const i18nSource = readFileSync(new URL("../public/modules/i18n.js", import.meta.url), "utf8");
const stylesSource = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
const accordionSource = readFileSync(new URL("../public/accordion.css", import.meta.url), "utf8");
const settingsSource = readFileSync(new URL("../src/components/SettingsPanel.jsx", import.meta.url), "utf8");

test("tracking marks applied frames edited and stopped frames pending", () => {
  assert.match(appSource, /function markTrackingFailed\(target, batch\)/);
  assert.match(appSource, /target\.status = "pending"/);
  assert.match(appSource, /target\.status = "edited"/);
  assert.match(appSource, /await selectQueueItem\(focusIndex\)/);
  assert.match(appSource, /\$\("tracking-start"\)\.value = String\(item\.frameIndex \+ 1\)/);
});

test("failed tracking frames render a red pending status", () => {
  assert.match(queueModuleSource, /const failed = Boolean\(file\.trackingLost\)/);
  assert.match(queueModuleSource, /\$\{failed \? " tracking-failed"/);
  assert.match(queueModuleSource, /const statusClass = failed \? "failed"/);
  assert.match(stylesSource, /\.queue-status\.failed/);
  assert.match(stylesSource, /\.queue-status\.edited/);
});

test("GIF intake leaves the canvas on its first frame", () => {
  assert.match(appSource, /showFile\(state\.files\.length - items\.length\)/);
});

test("edited status is translated in every locale", () => {
  for (const label of ["Editado", "Edited", "編集済み", "已编辑"]) {
    assert.match(i18nSource, new RegExp(`"status\\.edited": "${label}"`));
  }
});

test("manual layers inherit the selected style and become edited", () => {
  assert.match(appSource, /mode: state\.defaultMode \|\| "pixelate"/);
  assert.match(appSource, /item\.status = "edited"/);
  assert.match(appSource, /function applyCensorMode\(mode\)/);
});

test("style cards are enabled before a layer exists", () => {
  for (const mode of ["pixelate", "blur", "lines", "glow-white"]) {
    assert.doesNotMatch(settingsSource, new RegExp(`data-style-button="${mode}" disabled`));
  }
  assert.doesNotMatch(settingsSource, /data-style-button="[^"]+"[^>]*disabled/);
  assert.match(appSource, /setUiSignal\("activeStyle"/);
});

test("leading help text is not clipped by the accordion overflow", () => {
  assert.match(accordionSource, /\.settings-accordion \.accordion-panel-inner > \.help:first-child/);
});
