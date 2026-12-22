import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = ["app", "modules/tracking", "modules/detection"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");
const mainSource = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");

test("the controller imports shared state and visual modules", () => {
  assert.match(appSource, /from "\.\/modules\/store\.js"/);
  assert.match(appSource, /from "\.\/modules\/geometry\.js"/);
  assert.match(appSource, /from "\.\/modules\/effects\.js"/);
  assert.match(appSource, /from "\.\/modules\/i18n\.js"/);
  assert.match(appSource, /from "\.\/modules\/settings\.js"/);
  assert.match(appSource, /from "\.\/modules\/queue\.js"/);
  assert.match(appSource, /from "\.\/modules\/layers\.js"/);
  assert.doesNotMatch(appSource, /^const state = \{/m);
  assert.match(appSource, /function applyStoredSettings\(\)/);
  assert.match(appSource, /document\.addEventListener\("change", persistSettings\)/);
  assert.match(appSource, /setUiSignal\("queueCount"/);
  assert.match(appSource, /setUiSignal\("activeStyle"/);
  assert.match(appSource, /setUiSignal\("globalScopeText"/);
  assert.match(appSource, /setUiSignal\("paddingValue"/);
  // The panel no longer keeps a running log: the dialog and the banner say it.
  assert.doesNotMatch(appSource, /setUiSignal\("trackingSummary"/);
  assert.doesNotMatch(appSource, /\$\("tracking-summary"\)\.textContent/);
  assert.doesNotMatch(appSource, /classList\.toggle\("active", button\.dataset\.styleButton/);
  assert.match(mainSource, /window\.__censorStationSignals = uiSignals/);
  assert.match(mainSource, /CENSOR_STATION_CONFIG/);
  assert.match(appSource, /from "\.\/modules\/runtime\.js"/);
  assert.match(appSource, /from "\.\/sam2\.js"/);
  assert.match(appSource, /propagateWithSam2/);
  // One tracker for every mode: the browser module, never a server route.
  assert.match(appSource, /window\.__censorStationSam2/);
  assert.doesNotMatch(appSource, /\/api\/sam2\/track/);
  assert.match(appSource, /if \(!desktop\) throw new Error\("El detector/);
  assert.doesNotMatch(appSource, /censor-global-state/);
});

test("the controller is injected as an ES module", () => {
  assert.match(mainSource, /controller\.type = "module"/);
  assert.match(mainSource, /controller\.src = "\/app\.js"/);
});

test("the arrow keys step through the queue without stealing them from inputs", () => {
  assert.match(appSource, /event\.key === "ArrowRight" \? 1 : -1/);
  assert.match(appSource, /selectQueueItem\(next\)/);
  // A focused slider or number field must keep its own arrow behaviour.
  assert.match(appSource, /tag === "INPUT" \|\| tag === "SELECT"/);
});
