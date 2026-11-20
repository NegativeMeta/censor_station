import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const decoderSource = readFileSync(new URL("../src/browserGif.js", import.meta.url), "utf8");
const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

test("browser GIF decoding reports live frame progress", () => {
  assert.match(decoderSource, /onExtractProgress\?\.\(0, raw\.length\)/);
  assert.match(decoderSource, /onExtractProgress\?\.\(index \+ 1, raw\.length\)/);
  assert.match(decoderSource, /await new Promise\(\(resolve\) => setTimeout\(resolve, 0\)\)/);
  assert.match(appSource, /decodeGif\(file, \{ maxFrames: GIF_FRAME_CAP, onExtractProgress \}\)/);
});
