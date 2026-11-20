// Deploy the static web build to a free Hugging Face Static Space.
// Build on the Windows side, then upload through the WSL `hf` CLI.
// Usage: npm run deploy:hf [-- --skip-build] [owner/space]
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const skipBuild = args.includes("--skip-build");
const repo = args.find((arg) => !arg.startsWith("--")) || process.env.HF_SPACE_REPO || "negativemeta/censor-station";
const root = path.resolve(".");
const dist = path.join(root, "dist");
const onWindows = process.platform === "win32";

const run = (command, commandArgs, options = {}) => {
  const result = spawnSync(command, commandArgs, { cwd: root, stdio: "inherit", ...options });
  if (result.error) throw result.error;
  return result.status ?? 1;
};

const wslCommand = (command) => {
  const result = spawnSync("wsl.exe", ["bash", "-lc", command], { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  return result.status ?? 1;
};

const wslPath = (windowsPath) => {
  const match = /^([A-Za-z]):[\\/](.*)$/.exec(windowsPath);
  if (!match) return windowsPath;
  return `/mnt/${match[1].toLowerCase()}/${match[2].replace(/\\/g, "/")}`;
};

const quote = (part) => `'${part.replaceAll("'", "'\\''")}'`;
const hf = (command) => {
  if (!onWindows) return run("hf", command);
  return wslCommand(`hf ${command.map(quote).join(" ")}`);
};

if (!skipBuild) {
  const build = run(process.execPath, [path.join("tools", "build-web.mjs")]);
  if (build !== 0) process.exit(build);
} else {
  console.log("[deploy] skipping build; using the existing dist/");
}

mkdirSync(dist, { recursive: true });
writeFileSync(path.join(dist, "README.md"), `---
title: Censor Station
emoji: 🐴
colorFrom: purple
colorTo: pink
sdk: static
app_file: index.html
pinned: false
---

Static web build of Censor Station. Processing stays in the browser; the ONNX
detector is loaded from the model repository.
`);

const auth = onWindows
  ? spawnSync("wsl.exe", ["bash", "-lc", "hf auth whoami"], { cwd: root, encoding: "utf8" })
  : spawnSync("hf", ["auth", "whoami"], { cwd: root, encoding: "utf8" });
if (auth.status !== 0) {
  console.error("Hugging Face CLI is not authenticated. Run `wsl.exe bash -lc 'hf auth login'` first, then retry.");
  process.exit(1);
}

const created = hf(["repo", "create", repo, "--repo-type", "space", "--space-sdk", "static"]);
if (created !== 0) console.warn(`[hf] Space may already exist; continuing with upload: ${repo}`);
const uploaded = hf(["upload", repo, onWindows ? wslPath(dist) : dist, ".", "--repo-type", "space"]);
if (uploaded !== 0) process.exit(uploaded);
console.log(`[hf] deployed: https://huggingface.co/spaces/${repo}`);
