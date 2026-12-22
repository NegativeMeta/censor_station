import { MODEL_URL } from "./detectorModel.js";
import { createSam2Web } from "./sam2Web.js";

// Terminating the worker also drops ONNX's WebGPU buffer pools and WASM heap.
// Keep the editor, user files and masks in the main thread.
export function createModelClient(modelUrl = MODEL_URL, spawn = () =>
  new Worker(new URL("./modelWorker.js", import.meta.url), { type: "module" })) {
  let worker, unloading, nextId = 0, generation = 0;
  let status = { state: "idle" }, loaded = false, runtime = "unavailable";
  const pending = new Map();
  const { signature, sameScene } = createSam2Web();

  function reset(error) {
    generation++;
    worker?.terminate();
    worker = null;
    for (const task of pending.values()) task.reject(error);
    pending.clear();
    status = { state: "idle" };
    loaded = false;
    runtime = "unavailable";
  }

  function request(method, payload, transfers = [], onFrame, isCancelled) {
    return new Promise((resolve, reject) => {
      if (unloading) throw new Error("Models are unloading");
      if (!worker) {
        const current = worker = spawn();
        current.onerror = event => {
          if (current === worker) reset(new Error(event.message || "Model worker failed"));
        };
        current.onmessage = ({ data }) => {
          const task = pending.get(data.id);
          if (!task) return;
          if (data.progress != null) {
            task.onFrame?.(data.progress);
            return;
          }
          pending.delete(data.id);
          status = data.status;
          loaded = Boolean(data.loaded);
          if (data.result?.runtime) runtime = data.result.runtime;
          if (data.error) task.reject(new Error(data.error));
          else task.resolve(data.result);
        };
      }
      const id = ++nextId;
      worker.postMessage({ id, method, payload }, transfers);
      const timer = isCancelled && setInterval(() => {
        if (isCancelled()) {
          clearInterval(timer);
          worker.postMessage({ id, method: "cancel" });
        }
      }, 80);
      pending.set(id, {
        onFrame,
        resolve(value) { clearInterval(timer); resolve(value); },
        reject(error) { clearInterval(timer); reject(error); },
      });
    });
  }

  function unload() {
    generation++;
    if (unloading) return unloading;
    if (!worker) return Promise.resolve();
    const reason = new Error("Models unloaded");
    if (pending.size) {
      reset(reason);
      return Promise.resolve();
    }
    let timer;
    unloading = Promise.race([
      request("unload"),
      new Promise(resolve => { timer = setTimeout(resolve, 3000); }),
    ]).finally(() => {
      clearTimeout(timer);
      reset(reason);
      unloading = null;
    });
    return unloading;
  }

  async function withBitmap(method, image, payload) {
    const epoch = generation;
    const bitmap = await createImageBitmap(image);
    try {
      if (epoch !== generation) throw new Error("Models unloaded");
      return await request(method, { ...payload, image: bitmap }, [bitmap]);
    } finally {
      bitmap.close();
    }
  }

  const detector = {
    modelUrl, unload,
    get runtime() { return runtime; },
    isLoaded: () => loaded,
    isAvailable: () => Boolean(globalThis.navigator?.gpu || globalThis.WebAssembly),
    detect: (image, options) => withBitmap("detect", image, { options, modelUrl }),
  };
  const sam = {
    signature, sameScene, unload, available: true,
    status: () => ({ ...status }),
    load: () => request("load"),
    diagnose: ({ image, ...args }) => withBitmap("diagnose", image, args),
    async propagate({ onFrame, isCancelled, frames, seedMask, ...rest }) {
      const epoch = generation;
      const sources = frames.map(frame => typeof frame === "string" ? frame : frame.src);
      const bitmap = seedMask && typeof seedMask !== "string" ? await createImageBitmap(seedMask) : null;
      try {
        if (epoch !== generation) throw new Error("Models unloaded");
        return await request("propagate", { ...rest, frames: sources, seedMask: bitmap || seedMask },
          bitmap ? [bitmap] : [], onFrame, isCancelled);
      } finally {
        bitmap?.close();
      }
    },
    finishTracking() { if (worker) return request("finish"); },
  };
  return { detector, sam, unload };
}
