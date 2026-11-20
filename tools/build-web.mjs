// Build a deployable static frontend. The large ONNX model is intentionally not
// copied into dist; the web build loads it from VITE_WEB_MODEL_URL (or the
// Hugging Face default inside the detector).
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";

const vite = path.resolve("node_modules/vite/bin/vite.js");
const child = spawn(process.execPath, [vite, "build"], {
  stdio: "inherit",
  env: { ...process.env, VITE_APP_MODE: "web" },
});
child.on("exit", (code) => {
  if (code) process.exit(code);
  rmSync(path.resolve("dist/models"), { recursive: true, force: true });
  console.log("[build:web] static build ready in dist/ (model served remotely)");
});
