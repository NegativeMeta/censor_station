// Pure video-predictor math for SAM 2.1 tiny (no ONNX Runtime, no DOM):
// the JS-side memory bank geometry that mirrors Transformers'
// _prepare_memory_conditioned_features. Kept separate from sam2Web.js so it
// can be unit-tested in Node.

export const SIZE = 1024; // encoder input
export const LOW = 256; // decoder low-res masks
export const TOKENS = 64 * 64; // positions in the lowest-resolution feature map
export const HIDDEN = 256;
export const MEM = 64;
export const NUM_MASKMEM = 7; // conditioning frame + up to 6 tracked memories
export const MAX_POINTERS = 16;
export const MEAN = [0.485, 0.456, 0.406];
export const STD = [0.229, 0.224, 0.225];

/**
 * sam2-params.bin layout (f32 little-endian):
 * noMemory (256), tpos (7×64), projW (64×256), projB (64) = 17152 floats.
 * Extracted from facebook/sam2.1-hiera-tiny; verified byte-identical to the
 * copies baked into the square-zero-labs export.
 */
export function parseParams(buf) {
  const a = new Float32Array(buf);
  const expected = HIDDEN + NUM_MASKMEM * MEM + MEM * HIDDEN + MEM;
  if (a.length !== expected) throw new Error(`SAM 2.1: parameters have unexpected size (${a.length} != ${expected})`);
  let o = 0;
  const take = (n) => a.subarray(o, (o += n));
  const noMemory = take(HIDDEN);
  const tpos = Array.from({ length: NUM_MASKMEM }, () => take(MEM));
  const projW = take(MEM * HIDDEN);
  const projB = take(MEM);
  return { noMemory, tpos, projW, projB };
}

/** Values of a .bin shipped as JSON-adjacent numeric arrays (params fallback). */
export function paramsFromArrays({ noMemory, tpos, projW, projB }) {
  const asF32 = (v, n, label) => {
    const f = v instanceof Float32Array ? v : Float32Array.from(v);
    if (f.length !== n) throw new Error(`SAM 2.1: ${label} has unexpected size (${f.length} != ${n})`);
    return f;
  };
  return {
    noMemory: asF32(noMemory, HIDDEN, "noMemory"),
    tpos: tpos.map((row) => asF32(row, MEM, "tpos row")),
    projW: asF32(projW, MEM * HIDDEN, "projW"),
    projB: asF32(projB, MEM, "projB"),
  };
}

/** Rounds to bf16 (Transformers stores the memories that way). */
export function roundBf16(a) {
  const u = new Uint32Array(a.buffer, a.byteOffset, a.length);
  for (let i = 0; i < u.length; i++) u[i] = (u[i] + 0x7fff + ((u[i] >>> 16) & 1)) & 0xffff0000;
  return a;
}

/** Pointer temporal encoding: 1D sine of dim 256 → Linear(256, 64). */
export function pointerPosEnc(t, p) {
  const half = HIDDEN / 2;
  const pe = new Float32Array(HIDDEN);
  for (let i = 0; i < half; i++) {
    const e = t / 10000 ** ((2 * Math.floor(i / 2)) / half);
    pe[i] = Math.sin(e);
    pe[half + i] = Math.cos(e);
  }
  const out = new Float32Array(MEM);
  for (let o = 0; o < MEM; o++) {
    let s = p.projB[o];
    for (let i = 0; i < HIDDEN; i++) s += p.projW[o * HIDDEN + i] * pe[i];
    out[o] = s;
  }
  return out;
}

/**
 * The jax vision_encoder declares the output of an If's then branch (Hiera's
 * position interpolation, which never runs at 1024²) with 5 dims, where shape
 * inference finds 4; ORT Web 1.30 rejects the model for it. Patches the
 * dim_value in the buffer itself, one byte, without changing its size.
 */
export function fixVisionShape(model) {
  const at = 10137;
  const want = [0x0a, 0x0a, 0x08, 0x08, 0x07, 0x12, 0x04, 0x0a, 0x02, 0x08, 0x05];
  if (!model || model.byteLength < at + want.length) throw new Error("SAM 2.1: encoder has unexpected layout");
  const b = new Uint8Array(model, at, want.length);
  if (b[10] === 0x04 && want.slice(0, 10).every((v, i) => b[i] === v)) return; // already patched
  if (!want.every((v, i) => b[i] === v)) throw new Error("SAM 2.1: encoder has unexpected layout");
  b[10] = 0x04;
}

/** NCHW (1, C, 64, 64) → (4096, 1, C). */
export function toSeq(nchw, c) {
  const out = new Float32Array(TOKENS * c);
  for (let ch = 0; ch < c; ch++) for (let t = 0; t < TOKENS; t++) out[t * c + ch] = nchw[ch * TOKENS + t];
  return out;
}

/** (4096, C) → NCHW (1, C, 64, 64). */
export function toNchw(seq, c) {
  const out = new Float32Array(TOKENS * c);
  for (let t = 0; t < TOKENS; t++) for (let ch = 0; ch < c; ch++) out[ch * TOKENS + t] = seq[t * c + ch];
  return out;
}

/** feats2 + no_memory_embedding: the conditioning frame uses no memory. */
export function withoutMemory(feats2, p) {
  const f = new Float32Array(feats2.length);
  for (let ch = 0; ch < HIDDEN; ch++) {
    for (let t = 0; t < TOKENS; t++) f[ch * TOKENS + t] = feats2[ch * TOKENS + t] + p.noMemory[ch];
  }
  return f;
}

/**
 * Memory-bank plan for frame `idx` (mirrors the Transformers selection with
 * stride 1 in eval): conditioning memories first (temporal row NUM_MASKMEM-1),
 * then the last NUM_MASKMEM-1 tracked frames back, nearest first. Missing
 * frames are skipped (the dynamic jax graph needs no padding). `reverse`
 * walks towards higher indices for backward propagation.
 *
 * @param condFrames   iterable of conditioning frame indices already stored
 * @param nonCondHas   (frameIndex) => boolean, tracked memories available
 * @returns {{blocks: {frame:number, kind:"cond"|"track", offset:number}[], pointerRefs: {frame:number, kind:"cond"|"track", diff:number}[]}}
 *   blocks: spatial memories in attention order, with their temporal rows
 *           (cond → row NUM_MASKMEM-1; offset k back → row k-1)
 *   pointerRefs: object-pointer sources in order, with their frame diffs
 *           (cond pointers in the past, then up to MAX_POINTERS-1 recent)
 */
export function planMemoryBank(idx, { condFrames = [], nonCondHas = () => false, numFrames = Infinity, reverse = false } = {}) {
  const step = reverse ? 1 : -1;
  const blocks = [];
  // Conditioning memories keep only those in the past (or at the frame), the
  // way the official predictor slices past pointers for eval. Without that,
  // a forward run would happily attend to a conditioning frame from the
  // future that the caller pre-seeded.
  const condPast = [...condFrames].filter((t) => (reverse ? t >= idx : t <= idx));
  for (const t of condPast) blocks.push({ frame: t, kind: "cond", offset: 0 });
  // Last NUM_MASKMEM-1 frames back. Forward enumerates furthest→nearest
  // (offsets NUM_MASKMEM-1 … 1) exactly like the official loop; reverse
  // enumerates nearest-first so idx+1 (offset 1) leads. Temporal rows always
  // follow the offset via blockTposRow, never the iteration order.
  const offsets = reverse
    ? Array.from({ length: NUM_MASKMEM - 1 }, (_, i) => i + 1)
    : Array.from({ length: NUM_MASKMEM - 1 }, (_, i) => NUM_MASKMEM - 1 - i);
  for (const off of offsets) {
    const t = idx + step * off;
    if (t < 0 || t >= numFrames) continue;
    if (nonCondHas(t)) blocks.push({ frame: t, kind: "track", offset: off });
  }

  const pointerRefs = [];
  for (const t of condPast) pointerRefs.push({ frame: t, kind: "cond", diff: Math.abs(idx - t) });
  const maxPtrs = Math.min(numFrames, MAX_POINTERS);
  for (let d = 1; d < maxPtrs; d++) {
    const t = idx + step * d;
    if (t < 0 || t >= numFrames) break;
    if (nonCondHas(t)) pointerRefs.push({ frame: t, kind: "track", diff: d });
  }
  return { blocks, pointerRefs, maxPtrs };
}

// The next frame only reads six spatial maps, but can still use older
// pointers. Each direction has a separate bank, with its seed kept apart.
export function pruneTrackingMemory(bank, idx, reverse) {
  for (const [frame, entry] of bank) {
    const age = reverse ? frame - idx : idx - frame;
    if (age < 0 || age >= MAX_POINTERS - 1) bank.delete(frame);
    else if (age >= NUM_MASKMEM - 1) entry.feat = null;
  }
}

/** Temporal row index inside tpos[] for a planned block. */
export function blockTposRow(block) {
  return block.kind === "cond" ? NUM_MASKMEM - 1 : block.offset - 1;
}

/**
 * Assemble the spatial memory tensors (features + positions) for a plan.
 * `memPos` is the shared spatial positional encoding (4096×64) returned by
 * the memory encoder; each block adds its temporal row.
 */
export function assembleSpatial(plan, memories, memPos, tpos) {
  const { blocks } = plan;
  const spatial = new Float32Array(blocks.length * TOKENS * MEM);
  const spatialPos = new Float32Array(spatial.length);
  blocks.forEach((block, b) => {
    const entry = memories.get(block.frame);
    if (!entry) throw new Error(`SAM 2.1: missing memory for frame ${block.frame}`);
    spatial.set(entry.feat, b * TOKENS * MEM);
    const tp = tpos[blockTposRow(block)];
    for (let t = 0; t < TOKENS; t++) {
      for (let c = 0; c < MEM; c++) spatialPos[(b * TOKENS + t) * MEM + c] = memPos[t * MEM + c] + tp[c];
    }
  });
  return { spatial, spatialPos };
}

/**
 * Assemble object-pointer tokens (each 256-d pointer → 4×64 tokens sharing
 * one temporal-PE row) for a plan.
 */
export function assemblePointers(plan, memories, params, maxPtrs = MAX_POINTERS) {
  const split = HIDDEN / MEM; // 4 tokens per pointer
  const refs = plan.pointerRefs;
  const pointer = new Float32Array(refs.length * HIDDEN);
  const pointerPos = new Float32Array(refs.length * HIDDEN);
  refs.forEach(({ frame, diff }, i) => {
    const entry = memories.get(frame);
    if (!entry) throw new Error(`SAM 2.1: missing pointer for frame ${frame}`);
    pointer.set(entry.pointer, i * HIDDEN);
    const pe = pointerPosEnc(diff / Math.max(maxPtrs - 1, 1), params);
    for (let s = 0; s < split; s++) pointerPos.set(pe, (i * split + s) * MEM);
  });
  return { pointer, pointerPos, tokens: refs.length * split };
}
