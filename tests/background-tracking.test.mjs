import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

test("tracking yields with a background-tab-safe timer", () => {
  assert.match(appSource, /function yieldTrackingStep\(\)/);
  assert.match(appSource, /document\.visibilityState === "visible"/);
  assert.match(appSource, /await yieldTrackingStep\(\)/);
  assert.doesNotMatch(appSource, /await new Promise\(\(resolve\) => requestAnimationFrame\(resolve\)\);\n\s*}\n\s*if \(state\.tracking\.cancel/);
});
