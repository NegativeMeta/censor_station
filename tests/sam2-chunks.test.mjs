import test from "node:test";
import assert from "node:assert/strict";
import { propagateWithSam2 } from "../public/modules/sam2.js";

const frames = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => ({ frameIndex: from + index }));
const encodeFrame = async (frame) => ({
  dataUrl: `frame-${frame.frameIndex}`,
  width: 100,
  height: 100,
  scale: 1,
});

function fakePost() {
  const calls = [];
  const post = async (body) => {
    calls.push(body);
    const polygons = {};
    const seed = body.seedPolygon || [[0, 0], [10, 0], [10, 10], [0, 10]];
    body.frames.forEach((_, index) => {
      // A believable answer: the outline sits where that frame is.
      polygons[String(body.frameIndices[index])] = seed.map(([x, y]) => [x + index, y]);
    });
    return { polygons };
  };
  return { post, calls };
}

test("every frame of the range is covered, seed included once", async () => {
  const { post, calls } = fakePost();
  const item = { frameIndex: 5 };
  const layers = await propagateWithSam2({
    paths: [frames(6, 15)],
    seed: { polygon: [[0, 0], [10, 0], [10, 10], [0, 10]] },
    item,
    encodeFrame,
    post,
    chunkSize: 4,
  });
  assert.deepEqual([...layers.keys()].sort((a, b) => a - b), [6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(calls.length, 3, "10 frames in chunks of 4 = 3 requests");
});

test("each chunk is seeded with the last outline of the previous one", async () => {
  const { post, calls } = fakePost();
  await propagateWithSam2({
    paths: [frames(6, 13)],
    seed: { polygon: [[0, 0], [10, 0], [10, 10], [0, 10]] },
    item: { frameIndex: 5 },
    encodeFrame,
    post,
    chunkSize: 4,
  });
  for (let index = 1; index < calls.length; index += 1) {
    const previous = calls[index - 1];
    const current = calls[index];
    const previousLast = previous.frameIndices[previous.frameIndices.length - 1];
    assert.equal(current.frameIndices[0], previousLast, "the chunk starts on the previous seed frame");
    assert.notEqual(current.frames[0], previous.frames[0], "the seed frame is carried, not re-fetched blindly");
    assert.equal(current.seedFrame, 0);
  }
});

test("chunk boundaries do not drift the outline", async () => {
  const { post } = fakePost();
  const layers = await propagateWithSam2({
    paths: [frames(1, 9)],
    seed: { polygon: [[0, 0], [10, 0], [10, 10], [0, 10]] },
    item: { frameIndex: 0 },
    encodeFrame,
    post,
    chunkSize: 3,
  });
  const ordered = [...layers.entries()].sort((a, b) => a[0] - b[0]);
  for (let index = 1; index < ordered.length; index += 1) {
    const [previousFrame, previousPolygon] = ordered[index - 1];
    const [frame, polygon] = ordered[index];
    assert.equal(polygon[0][0] - previousPolygon[0][0], frame - previousFrame, "each frame moves by one step");
  }
});

test("cancelling stops the run", async () => {
  const { post, calls } = fakePost();
  let encoded = 0;
  const layers = await propagateWithSam2({
    paths: [frames(1, 40)],
    seed: { polygon: [[0, 0], [10, 0], [10, 10], [0, 10]] },
    item: { frameIndex: 0 },
    encodeFrame: async (frame) => {
      encoded += 1;
      return encodeFrame(frame);
    },
    post,
    chunkSize: 4,
    isCancelled: () => encoded >= 5,
  });
  assert.equal(calls.length, 1, "only the first chunk was requested");
  assert.ok(layers.size > 0);
});

test("an empty answer stops the chain instead of looping forever", async () => {
  let requests = 0;
  const layers = await propagateWithSam2({
    paths: [frames(1, 40)],
    seed: { polygon: [[0, 0], [10, 0], [10, 10], [0, 10]] },
    item: { frameIndex: 0 },
    encodeFrame,
    post: async () => {
      requests += 1;
      return { polygons: {} };
    },
    chunkSize: 4,
  });
  assert.equal(requests, 1);
  assert.equal(layers.size, 0);
});

test("the first chunk of every path is seeded with the rendered mask", async () => {
  const { post, calls } = fakePost();
  const MASK = "data:image/png;base64,AAA";
  await propagateWithSam2({
    paths: [frames(11, 14), [9, 8, 7].map((frameIndex) => ({ frameIndex }))],
    seed: { polygon: [] },
    item: { frameIndex: 10 },
    encodeFrame,
    encodeMask: async () => MASK,
    post,
    chunkSize: 2,
  });
  assert.equal(calls.length, 4, "two chunks per direction");
  assert.equal(calls[0].seedMask, MASK, "the painted layer travels as a mask");
  assert.equal(calls[0].seedPolygon, undefined);
  assert.ok(calls[1].seedPolygon, "later chunks carry the outline the model produced");
  assert.equal(calls[1].seedMask, undefined);
  assert.equal(calls[2].seedMask, MASK, "the backward path restarts from the real mask");
});

test("both directions are covered from the same seed frame", async () => {
  const { post } = fakePost();
  const layers = await propagateWithSam2({
    paths: [frames(11, 14), [9, 8, 7, 6].map((frameIndex) => ({ frameIndex }))],
    seed: { polygon: [[0, 0], [10, 0], [10, 10], [0, 10]] },
    item: { frameIndex: 10 },
    encodeFrame,
    post,
    chunkSize: 8,
  });
  assert.deepEqual([...layers.keys()].sort((a, b) => a - b), [6, 7, 8, 9, 11, 12, 13, 14]);
});
