import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const gifSource = readFileSync(new URL("../src/browserGif.js", import.meta.url), "utf8");
const mainSource = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const appSource = ["app", "modules/output"]
  .map(file => readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8")).join("\n");

test("the browser pipeline prefers gifski-wasm and keeps gifenc as fallback", () => {
  assert.match(gifSource, /export async function encodeGifski/);
  assert.match(gifSource, /import\("gifski-wasm"\)/);
  assert.match(mainSource, /encodeGifski/);
  assert.match(appSource, /tools\.encodeGifski/);
  assert.match(appSource, /encoder = "gifski-wasm"/);
  assert.match(appSource, /tools\.encodeGif\(/);
  assert.match(appSource, /console\.info\(`\[CensorStation\].*GIF ensamblado con/);
  assert.match(appSource, /MB · \$\{encoder\}/);
});
