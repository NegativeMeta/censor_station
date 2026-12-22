import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { pruneTrackingMemory, planMemoryBank } from "../src/sam2VideoMath.js";
import * as sam from "../src/sam2Web.js";
import { propagateWithSam2 } from "../public/modules/sam2.js";

// Exercise the real chunk loop and guards with a deterministic decoder.
const source = readFileSync(new URL("../src/sam2Web.js", import.meta.url), "utf8");
const polygon = [[2, 2], [12, 2], [12, 12], [2, 12]];
function tracker({ failGpu = false, shrinkAt } = {}) {
  const calls = [];
  const ctx = {
    ...sam, performance, SIZE: 1024, MASK_SIZE: 256, status: {}, forceWasm: false,
    runtime: { providers: [failGpu ? "webgpu" : "wasm"] },
    load: async () => ctx.runtime ??= { providers: ["wasm"] },
    releaseSessions: async () => {},
    seedBoxFrom: () => [0, 0, 40, 40],
    loadImage: image => image,
    framePixels: () => new Uint8Array(4),
    maskToPolygon: () => polygon,
    maskArea: mask => mask.reduce((a, b) => a + b),
    runFrame: async (rt, image, index, { box }) => {
      if (rt.providers[0] === "webgpu") throw Error("device lost");
      calls.push({ index, seed: Boolean(box) });
      const mask = new Uint8Array(100).fill(1, 0, index === shrinkAt ? 10 : 100);
      return { mask, scores: [0.9], confident: 0.9 };
    },
  };
  vm.runInNewContext(source.slice(source.indexOf("function freshGuard"), source.indexOf("// Survives between"))
    + "let guard = freshGuard();\n"
    + source.slice(source.indexOf("async function propagate("), source.indexOf("async function releaseSessions")), ctx);
  const run = (length, options = {}) => propagateWithSam2({
    item: { frameIndex: 0 }, seed: { polygon },
    paths: [Array.from({ length }, (_, i) => ({ frameIndex: i + 1 }))],
    encodeFrame: frame => ({ image: frame, width: 32, height: 32, scale: 1 }),
    post: ctx.propagate, ...options,
  });
  return { calls, run, ctx };
}

test("65 targets use 66 inferences and one seed across five chunks", async () => {
  const { calls, run, ctx } = tracker();
  const layers = await run(65);
  assert.equal(layers.size, 65);
  assert.deepEqual(calls.map(c => c.index), Array.from({ length: 66 }, (_, i) => i));
  assert.equal(calls.filter(c => c.seed).length, 1);
  assert.equal(ctx.status.trace.length, 66);
});

test("area drift on the first frame after a boundary stops the pass", async () => {
  const { run, ctx } = tracker({ shrinkAt: 17 });
  assert.equal((await run(24)).size, 16);
  assert.equal(ctx.status.stoppedAt.frame, 17);
});

test("fallback stays on CPU and cancellation interrupts an active chunk", async () => {
  const { calls, run } = tracker({ failGpu: true });
  const layers = await run(32, { isCancelled: () => calls.length >= 4 });
  assert.equal(calls.length, 4);
  assert.equal(layers.size, 3);
});

test("binary expansion matches nearest neighbour at every pixel including edges", () => {
  const mask = Uint8Array.from({ length: 256 ** 2 }, (_, i) => i % 7 === 0 ? 1 : 0);
  const result = sam.expandMask(mask);
  for (let i = 0; i < result.length; i++) {
    const expected = mask[Math.floor(i / 4096) * 256 + Math.floor((i % 1024) / 4)];
    if (result[i] !== expected) assert.fail("pixel " + i);
  }
  assert.equal(result.length, 1024 ** 2);
});

test("long passes keep every planned feature and pointer in both directions", () => {
  for (const reverse of [true, false]) {
    const bank = new Map();
    for (let n = 1; n < 99; n++) {
      const idx = reverse ? 100 - n : n;
      bank.set(idx, { feat: true, pointer: true });
      pruneTrackingMemory(bank, idx, reverse);
      const plan = planMemoryBank(idx + (reverse ? -1 : 1), {
        reverse, numFrames: 101, nonCondHas: t => t > 0 && t < 100,
      });
      for (const { frame } of plan.blocks) assert.ok(bank.get(frame)?.feat);
      for (const { frame } of plan.pointerRefs) assert.ok(bank.get(frame)?.pointer);
      assert.ok(bank.size <= 15);
      assert.ok([...bank.values()].filter(entry => entry.feat).length <= 6);
    }
  }
});
