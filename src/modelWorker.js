import { createSam2Web } from "./sam2Web.js";
import { createWebDetector } from "./webDetector.js";

const sam = createSam2Web();
let detector;
let cancelled = null;

async function execute({ id, method, payload }) {
  switch (method) {
    case "detect":
      detector ??= createWebDetector(payload.modelUrl);
      return detector.detect(payload.image, payload.options);
    case "propagate":
      return sam.propagate({
        ...payload,
        isCancelled: () => cancelled === id,
        onFrame: progress => self.postMessage({ id, progress }),
      });
    case "finish":
      sam.finishTracking();
      return;
    case "load":
      await sam.load();
      return;
    case "diagnose":
      return sam.diagnose(payload);
    case "unload":
      await Promise.all([detector?.unload(), sam.unload()]);
      return;
    default:
      throw new Error("Unknown model operation");
  }
}

// Serialize ONNX calls, but allow cancellation messages during inference.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.method === "cancel") {
    cancelled = data.id;
    return;
  }
  queue = queue.then(async () => {
    const { id, payload } = data;
    try {
      const result = await execute(data);
      self.postMessage({ id, result, status: sam.status(), loaded: detector?.isLoaded() });
    } catch (error) {
      self.postMessage({ id, error: String(error.message || error), status: sam.status(), loaded: detector?.isLoaded() });
    } finally {
      payload?.image?.close?.();
      payload?.seedMask?.close?.();
    }
  });
};
