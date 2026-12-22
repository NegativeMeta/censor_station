import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = ["app", "modules/optimizer"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");
const stylesSource = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
const i18nSource = readFileSync(new URL("../public/modules/i18n.js", import.meta.url), "utf8");

test("unsupported browsers get an output-folder compatibility tooltip", () => {
  assert.match(appSource, /typeof window\.showDirectoryPicker !== "function"/);
  assert.match(appSource, /function syncFolderCompatibilityHints\(\)/);
  assert.match(appSource, /compat-tooltip/);
  assert.equal((i18nSource.match(/"toolbar\.outputUnsupported":/g) || []).length, 4);
  assert.match(stylesSource, /\.compat-tooltip \{/);
});
