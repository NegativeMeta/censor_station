import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const queueSource = readFileSync(new URL("../public/modules/queue.js", import.meta.url), "utf8");

test("queue rows are reused instead of rebuilt on every update", () => {
  assert.match(queueSource, /const rows = new Map\(\)/);
  assert.match(queueSource, /function createRow\(file\)/);
  assert.match(queueSource, /function updateRow\(node, file, index\)/);
  assert.match(queueSource, /if \(list\.children\[cursor\] !== node\)/);
  assert.doesNotMatch(queueSource, /list\.innerHTML = state\.files\.map/);
  assert.match(appSource, /createQueueView/);
});

test("queue thumbnails load lazily", () => {
  assert.match(queueSource, /thumb\.loading = "lazy"/);
  assert.match(queueSource, /thumb\.decoding = "async"/);
});
