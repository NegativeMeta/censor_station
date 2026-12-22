import test from "node:test";
import assert from "node:assert/strict";
import { runWithTensors } from "../src/webDetector.js";
import { createModelClient } from "../src/modelClient.js";

for (const failure of ["none", "run", "decode"]) {
  test("detector frees tensors when failure is " + failure, async () => {
    const disposed = [];
    const tensor = name => ({ dispose: () => disposed.push(name) });
    const session = {
      inputNames: ["image"],
      async run() {
        if (failure === "run") throw Error("run");
        return { masks: tensor("masks"), boxes: tensor("boxes") };
      },
    };
    const task = runWithTensors(session, tensor("input"), () => {
      if (failure === "decode") throw Error("decode");
      return 1;
    });
    if (failure === "none") assert.equal(await task, 1);
    else await assert.rejects(task, new RegExp(failure));
    assert.deepEqual(disposed, failure === "run" ? ["input"] : ["input", "masks", "boxes"]);
  });
}

test("unload cancels a pending load, ignores stale replies and allows reloading", async () => {
  const workers = [];
  const client = createModelClient("", () => {
    const worker = {
      postMessage({ id }) { this.id = id; },
      reply() { this.onmessage({ data: { id: this.id, status: { state: "ready" } } }); },
      terminate() { this.closed = true; },
    };
    workers.push(worker);
    return worker;
  });
  const pending = client.sam.load();
  await client.unload();
  await assert.rejects(pending, /unloaded/);
  assert.ok(workers[0].closed);
  workers[0].reply();
  assert.equal(client.sam.status().state, "idle");
  const reload = client.sam.load();
  workers[1].reply();
  await reload;
  assert.equal(client.sam.status().state, "ready");
  const stop = client.unload();
  assert.equal(client.unload(), stop);
  workers[1].reply();
  await stop;
  assert.ok(workers[1].closed);
  assert.equal(client.sam.status().state, "idle");
});
