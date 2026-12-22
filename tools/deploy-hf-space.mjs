// Deploy the static web build to a free Hugging Face Static Space.
// Build on the Windows side, then upload through the WSL `hf` CLI.
// Usage: npm run deploy:hf [-- --skip-build] [owner/space]
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const skipBuild = args.includes("--skip-build");
const repo = args.find((arg) => !arg.startsWith("--")) || process.env.HF_SPACE_REPO || "negativemeta/censor-station";
const root = path.resolve(".");
const dist = path.join(root, "dist-web");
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
  console.log("[deploy] skipping build; using the existing dist-web/");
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

const walk = (dir, base = dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full).split(path.sep).join("/");
    return entry.isDirectory() ? walk(full, base) : [rel];
  });

// A Space keeps every file it ever received, so each build leaves its old
// hashed bundles behind. Delete the ones this build no longer references.
const remoteFiles = () => {
  const script = `from huggingface_hub import HfApi\nprint("\\n".join(HfApi().list_repo_files("${repo}", repo_type="space")))`;
  const call = onWindows
    ? spawnSync("wsl.exe", ["bash", "-lc", `python3 -c ${quote(script)}`], { encoding: "utf8" })
    : spawnSync("python3", ["-c", script], { encoding: "utf8" });
  if (call.status !== 0) {
    console.warn("[hf] could not list the Space; skipping the cleanup");
    return [];
  }
  return call.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
};

const created = hf(["repo", "create", repo, "--repo-type", "space", "--space-sdk", "static"]);
if (created !== 0) console.warn(`[hf] Space may already exist; continuing with upload: ${repo}`);
const uploaded = hf(["upload", repo, onWindows ? wslPath(dist) : dist, ".", "--repo-type", "space"]);
if (uploaded !== 0) process.exit(uploaded);

const keep = new Set(walk(dist));
const stale = remoteFiles().filter((file) => !keep.has(file) && file !== ".gitattributes");
if (stale.length) {
  console.log(`[hf] dropping ${stale.length} file(s) from earlier builds`);
  const removed = hf(["repo-files", "delete", repo, ...stale, "--repo-type", "space"]);
  if (removed !== 0) console.warn("[hf] some stale files could not be removed");
}

console.log(`[hf] deployed: https://huggingface.co/spaces/${repo}`);
