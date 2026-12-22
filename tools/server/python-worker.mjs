import path from "node:path";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";

function pythonPath(projectRoot, executable) {
  if (executable) return executable;
  const localPython = process.platform === "win32"
    ? path.join(projectRoot, ".venv", "Scripts", "python.exe")
    : path.join(projectRoot, ".venv", "bin", "python");
  const fallbackPython = process.platform === "win32" ? "py" : "python3";
  return process.env.PYTHON || (existsSync(localPython) ? localPython : fallbackPython);
}

/** Create a persistent, ordered JSONL worker backed by a Python module. */
export function createPythonWorker({ projectRoot, moduleName, label, pythonExecutable }) {
  const state = { child: null, buffer: "", pending: [] };

  function rejectPending(error) {
    const pending = state.pending.splice(0);
    for (const request of pending) request.reject(error);
  }

  let stopping;

  function ensure() {
    if (state.child && !state.child.killed) return state.child;

    const python = pythonPath(projectRoot, pythonExecutable);
    const args = process.platform === "win32" && python === "py"
      ? ["-3", "-m", moduleName]
      : ["-m", moduleName];
    const child = spawn(python, args, { windowsHide: true, cwd: projectRoot });
    state.child = child;
    state.buffer = "";

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (state.child !== child) return;
      state.buffer += chunk;
      let newline;
      while ((newline = state.buffer.indexOf("\n")) >= 0) {
        const line = state.buffer.slice(0, newline).trim();
        state.buffer = state.buffer.slice(newline + 1);
        if (!line) continue;
        const request = state.pending[0];
        if (!request) continue;
        try {
          const result = JSON.parse(line);
          if (!result.ok) {
            state.pending.shift();
            request.reject(new Error(result.error || `${label} devolvió un error.`));
          } else if (result.progress === true && request.onProgress) {
            // Progress lines keep the request at the head of the queue so the
            // final response still resolves the same caller.
            try { request.onProgress(result); } catch { /* progress must never break the stream */ }
          } else {
            state.pending.shift();
            request.resolve(result);
          }
        } catch {
          state.pending.shift();
          request.reject(new Error(`${label} devolvió una respuesta inválida.`));
        }
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => console.error(`[${label}] ${chunk.trim()}`));
    child.on("error", (error) => {
      if (state.child !== child) return;
      state.child = null;
      rejectPending(new Error(`No se pudo iniciar ${label}: ${error.message}`));
    });
    child.on("close", (code) => {
      if (state.child !== child) return;
      state.child = null;
      if (state.pending.length) rejectPending(new Error(`${label} terminó con código ${code ?? "desconocido"}.`));
    });
    return child;
  }

  return {
    request(payload, { onProgress } = {}) {
      if (stopping) return Promise.reject(new Error(label + " está cerrándose."));
      const child = ensure();
      return new Promise((resolve, reject) => {
        state.pending.push({ resolve, reject, onProgress });
        try {
          child.stdin.write(`${JSON.stringify(payload)}\n`);
        } catch (error) {
          state.pending.pop();
          reject(error);
        }
      });
    },
    stop() {
      if (stopping) return stopping;
      const child = state.child;
      if (!child) return;
      stopping = new Promise((resolve, reject) => {
        child.once("close", resolve);
        child.once("error", reject);
        if (!child.kill() && child.exitCode === null) reject(new Error("No se pudo detener " + label));
      }).finally(() => { stopping = null; });
      rejectPending(new Error(label + " fue detenido."));
      return stopping;
    },
  };
}
