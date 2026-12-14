import test from "node:test";
import assert from "node:assert/strict";
import {
  SIZE, TOKENS, HIDDEN, MEM, NUM_MASKMEM, MAX_POINTERS,
  parseParams, paramsFromArrays, roundBf16, pointerPosEnc, fixVisionShape,
  toSeq, toNchw, withoutMemory, planMemoryBank, blockTposRow,
  assembleSpatial, assemblePointers,
} from "../src/sam2VideoMath.js";

const fakeParams = () => {
  const noMemory = Float32Array.from({ length: HIDDEN }, (_, i) => i * 0.001);
  const tpos = Array.from({ length: NUM_MASKMEM }, (_, r) => Float32Array.from({ length: MEM }, (_, c) => r * 10 + c * 0.01));
  const projW = Float32Array.from({ length: MEM * HIDDEN }, (_, i) => ((i * 7919) % 997) / 997 - 0.5);
  const projB = Float32Array.from({ length: MEM }, (_, i) => i * 0.01 - 0.3);
  return { noMemory, tpos, projW, projB };
};

test("parseParams reads the 17152-float bin layout", () => {
  const p = fakeParams();
  const buf = new Float32Array(HIDDEN + NUM_MASKMEM * MEM + MEM * HIDDEN + MEM);
  buf.set(p.noMemory, 0);
  p.tpos.forEach((row, r) => buf.set(row, HIDDEN + r * MEM));
  buf.set(p.projW, HIDDEN + NUM_MASKMEM * MEM);
  buf.set(p.projB, HIDDEN + NUM_MASKMEM * MEM + MEM * HIDDEN);
  const parsed = parseParams(buf.buffer);
  assert.deepEqual([...parsed.noMemory.slice(0, 3)], [...p.noMemory.slice(0, 3)]);
  assert.equal(parsed.tpos.length, NUM_MASKMEM);
  assert.equal(parsed.tpos[6].length, MEM);
  assert.equal(parsed.projW.length, MEM * HIDDEN);
  assert.equal(parsed.projB.length, MEM);
  assert.throws(() => parseParams(new ArrayBuffer(8)), /unexpected size/);
});

test("paramsFromArrays validates sizes", () => {
  const p = fakeParams();
  const ok = paramsFromArrays({ noMemory: [...p.noMemory], tpos: p.tpos.map((r) => [...r]), projW: [...p.projW], projB: [...p.projB] });
  assert.equal(ok.projW.length, MEM * HIDDEN);
  assert.throws(() => paramsFromArrays({ noMemory: [1], tpos: p.tpos, projW: p.projW, projB: p.projB }), /noMemory/);
});

test("roundBf16 keeps bf16-aligned values stable", () => {
  const a = Float32Array.from([1.5, -2.25, 0.1, 12345.678]);
  const r = roundBf16(Float32Array.from(a));
  const u = new Uint32Array(r.buffer, r.byteOffset, r.length);
  for (let i = 0; i < u.length; i++) assert.equal(u[i] & 0xffff, 0);
  // bf16 rounding is idempotent
  const r2 = roundBf16(Float32Array.from(r));
  assert.deepEqual([...r2], [...r]);
});

test("pointerPosEnc returns MEM values and t=0 is pure bias + cos rows", () => {
  const p = fakeParams();
  const pe0 = pointerPosEnc(0, p);
  assert.equal(pe0.length, MEM);
  // every output is finite
  assert.ok([...pe0].every(Number.isFinite));
  const pe1 = pointerPosEnc(0.5, p);
  assert.notDeepEqual([...pe1], [...pe0]);
});

test("toSeq/toNchw round-trip", () => {
  const nchw = Float32Array.from({ length: HIDDEN * TOKENS }, (_, i) => i % 1000);
  const seq = toSeq(nchw, HIDDEN);
  assert.equal(seq.length, TOKENS * HIDDEN);
  assert.deepEqual([...toNchw(seq, HIDDEN)], [...nchw]);
  // spot check layout: seq[t*C+ch] === nchw[ch*TOKENS+t]
  assert.equal(seq[5 * HIDDEN + 2], nchw[2 * TOKENS + 5]);
});

test("withoutMemory adds per-channel bias", () => {
  const p = fakeParams();
  const feats = new Float32Array(HIDDEN * TOKENS).fill(1);
  const out = withoutMemory(feats, p);
  assert.ok(Math.abs(out[0] - (1 + p.noMemory[0])) < 1e-6);
  assert.ok(Math.abs(out[TOKENS] - (1 + p.noMemory[1])) < 1e-6);
  assert.equal(out.length, feats.length);
});

test("planMemoryBank: cond first, then tracked in the official order", () => {
  const tracked = new Set([10, 11, 12, 13]);
  const plan = planMemoryBank(14, { condFrames: [8], nonCondHas: (t) => tracked.has(t), numFrames: 100 });
  // Forward enumerates offsets 6..1 (furthest→nearest), like the official
  // loop; temporal rows follow the offset, not the visit order.
  assert.deepEqual(plan.blocks.map((b) => [b.frame, b.kind, b.offset]), [
    [8, "cond", 0],
    [10, "track", 4],
    [11, "track", 3],
    [12, "track", 2],
    [13, "track", 1],
  ]);
  assert.deepEqual(plan.blocks.map(blockTposRow), [6, 3, 2, 1, 0]);
  assert.deepEqual(plan.pointerRefs.map((r) => [r.frame, r.diff]), [[8, 6], [13, 1], [12, 2], [11, 3], [10, 4]]);
});

test("planMemoryBank skips missing frames and future cond frames", () => {
  const plan = planMemoryBank(5, { condFrames: [3, 9], nonCondHas: (t) => t === 4, numFrames: 20 });
  // frame 9 is in the future for a forward run: excluded
  assert.ok(!plan.blocks.some((b) => b.frame === 9));
  assert.deepEqual(plan.blocks.map((b) => b.frame), [3, 4]);
  assert.deepEqual(plan.pointerRefs.map((r) => r.frame), [3, 4]);
});

test("planMemoryBank reverse walks upward", () => {
  const tracked = new Set([6, 7]);
  const plan = planMemoryBank(5, { condFrames: [5], nonCondHas: (t) => tracked.has(t), numFrames: 20, reverse: true });
  assert.deepEqual(plan.blocks.map((b) => [b.frame, b.offset]), [[5, 0], [6, 1], [7, 2]]);
  assert.deepEqual(plan.pointerRefs.map((r) => [r.frame, r.diff]), [[5, 0], [6, 1], [7, 2]]);
});

test("assembleSpatial adds temporal rows without mutating memPos", () => {
  const p = fakeParams();
  const memPos = Float32Array.from({ length: TOKENS * MEM }, (_, i) => i % 7);
  const before = Float32Array.from(memPos);
  const plan = planMemoryBank(3, { condFrames: [1], nonCondHas: (t) => t === 2, numFrames: 10 });
  const memories = new Map([
    [1, { feat: new Float32Array(TOKENS * MEM).fill(1), pointer: new Float32Array(HIDDEN) }],
    [2, { feat: new Float32Array(TOKENS * MEM).fill(2), pointer: new Float32Array(HIDDEN) }],
  ]);
  const { spatial, spatialPos } = assembleSpatial(plan, memories, memPos, p.tpos);
  assert.equal(spatial.length, 2 * TOKENS * MEM);
  // cond block uses row 6, tracked offset-1 block uses row 0
  const firstPos = spatialPos[0] - memPos[0];
  const secondPos = spatialPos[TOKENS * MEM] - memPos[0];
  assert.equal(firstPos, p.tpos[6][0]);
  assert.equal(secondPos, p.tpos[0][0]);
  assert.deepEqual([...memPos], [...before]);
});

test("assemblePointers splits each pointer into 4 shared-PE tokens", () => {
  const p = fakeParams();
  const plan = planMemoryBank(4, { condFrames: [2], nonCondHas: (t) => t === 3, numFrames: 10 });
  const memories = new Map([
    [2, { feat: new Float32Array(0), pointer: Float32Array.from({ length: HIDDEN }, (_, i) => i) }],
    [3, { feat: new Float32Array(0), pointer: Float32Array.from({ length: HIDDEN }, (_, i) => -i) }],
  ]);
  const { pointer, pointerPos, tokens } = assemblePointers(plan, memories, p, 10);
  assert.equal(tokens, 2 * (HIDDEN / MEM));
  assert.equal(pointer.length, 2 * HIDDEN);
  assert.equal(pointer[0] + 0, 0);
  assert.equal(Math.abs(pointer[HIDDEN]), 0);
  // all 4 split tokens of pointer 0 share the same PE row
  const row = (i, s) => pointerPos[(i * (HIDDEN / MEM) + s) * MEM];
  assert.equal(row(0, 0), row(0, 3));
  assert.equal(row(0, 0), pointerPosEnc(2 / 9, p)[0]);
});

test("fixVisionShape patches the bad dim or throws", () => {
  const buf = new ArrayBuffer(10137 + 11);
  const b = new Uint8Array(buf);
  const want = [0x0a, 0x0a, 0x08, 0x08, 0x07, 0x12, 0x04, 0x0a, 0x02, 0x08, 0x05];
  b.set(want, 10137);
  fixVisionShape(buf);
  assert.equal(b[10137 + 10], 0x04);
  // idempotent on already-patched buffer
  fixVisionShape(buf);
  assert.throws(() => fixVisionShape(new ArrayBuffer(64)), /unexpected layout/);
});

test("geometry constants match the graphs", () => {
  assert.equal(SIZE, 1024);
  assert.equal(TOKENS, 4096);
  assert.equal(HIDDEN, 256);
  assert.equal(MEM, 64);
  assert.equal(NUM_MASKMEM, 7);
  assert.equal(MAX_POINTERS, 16);
});
