// Run after npm run build. Uses an isolated headless Chrome profile, the local
// ONNX file, and a synthetic canvas. GPU readings include other applications.
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { readFile, mkdtemp, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { serveModel } from "./server/models.mjs";

const includeSam = process.argv.includes("--sam");
const offline = process.argv.includes("--offline");
// --editor reuses the isolated profile and loopback server without a GPU test.
const editor = process.argv.includes("--editor");
function chromeMemory(pid) {
  if (process.platform !== "win32") return "";
  const script = `
    $children = @(Get-CimInstance Win32_Process -Filter "ParentProcessId = ${pid}" | Select-Object -ExpandProperty ProcessId)
    $ids = @(${pid}) + $children
    $sum = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory |
      Where-Object { $ids -contains [int]($_.Name.Split('_')[1]) } |
      Measure-Object -Property DedicatedUsage -Sum
    if ($sum.Count) { [Math]::Round($sum.Sum / 1MB) }
  `;
  const value = execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { windowsHide: true });
  return "Chrome " + (value.toString().trim() || "unknown") + " MiB";
}
const buildDir = process.argv.includes("--web") ? "dist-web" : "dist";
const html = await readFile(buildDir + "/index.html", "utf8");
const test = editor ? await readFile("tools/check-editor.html", "utf8") : `<script type="module">
const report = text => fetch("/report?text=" + encodeURIComponent(text));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  const detector = window.__censorStationWebDetector;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  canvas.getContext("2d").fillRect(30, 30, 300, 300);
  await wait(1500);
  await report("baseline");
  for (let i = 1; i <= 3; i++) {
    for (let j = 0; j < 5; j++) await detector.detect(canvas, { threshold: 0.99 });
    if (${includeSam}) {
      const sam = window.__censorStationSam2;
      await report("detector only");
      const source = canvas.toDataURL();
      await sam.propagate({ frames: [source, source], width: 512, height: 512, seedMask: canvas });
      await sam.finishTracking();
      await report("SAM " + sam.status().device + " " + sam.status().state);
      if (sam.status().device !== "webgpu") throw Error("SAM WebGPU unavailable");
    }
    await report("cycle " + i + " loaded " + detector.runtime);
    if (detector.runtime !== "webgpu") throw Error("WebGPU unavailable");
    document.getElementById("unload-model").click();
    await wait(3500);
    if (detector.isLoaded() || window.__censorStationSam2.status().state !== "idle") throw Error("Still loaded");
    await report("cycle " + i + " unloaded");
  }
  await report("done");
} catch (error) { await report("failed " + error.message); }
</script>`;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const file = url.pathname;
  if (offline) res.setHeader("Content-Security-Policy", "connect-src 'self' blob: data:");
  if (buildDir === "dist-web" && (file.startsWith("/models/") || file.startsWith("/api/"))) {
    console.error("Unexpected local service", file);
    res.writeHead(404).end();
    finish(true);
    return;
  }
  if (file.startsWith("/models/")) return serveModel(file.slice(8), res, offline);
  if (file === "/report") {
    const text = url.searchParams.get("text") || "";
    if (editor) console.log(text);
    else {
      const used = execFileSync("nvidia-smi", ["--query-gpu=memory.used", "--format=csv,noheader"], { windowsHide: true });
      console.log(text, used.toString().trim(), chromeMemory(browser.pid));
    }
    res.end();
    if (text === "done" || text.startsWith("failed")) finish(text !== "done");
    return;
  }
  if (file === "/api/model/unload") return res.end('{"ok":true}');
  if (file === "/") {
    res.setHeader("content-type", "text/html");
    return res.end(html.replace("</body>", test + "</body>"));
  }
  if (!/^\/[\w./-]+$/.test(file) || file.includes("..")) return res.writeHead(404).end();
  try {
    const data = await readFile(buildDir + file);
    const types = { ".js": "text/javascript", ".wasm": "application/wasm", ".css": "text/css" };
    res.setHeader("content-type", types[path.extname(file)] || "application/octet-stream");
    res.end(data);
  } catch { res.writeHead(404).end(); }
});
const profile = await mkdtemp(path.join(tmpdir(), "censor-vram-"));
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const browser = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ["--headless", "--no-first-run", "--disable-background-networking", "--user-data-dir=" + profile,
    "http://127.0.0.1:" + server.address().port], { windowsHide: true, stdio: "ignore" });
const timeout = setTimeout(() => finish(true), includeSam ? 360000 : 120000);
browser.once("close", async () => {
  const dir = await realpath(profile);
  if (path.dirname(dir) === await realpath(tmpdir()) && path.basename(dir) === path.basename(profile)) {
    await rm(dir, { recursive: true, maxRetries: 8, retryDelay: 300 });
  }
});
browser.on("error", error => { console.error(error); finish(true); });
function finish(failed) {
  clearTimeout(timeout);
  process.exitCode = Number(failed);
  browser.kill();
  server.close();
  server.closeAllConnections();
}
