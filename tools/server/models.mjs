import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const sam = "jax-image-tools/sam21-tiny-video-onnx/resolve/3cb090d9d0b4c897281fdcac7765c0f3a888c49f";
const detector = "negativemeta/censor-station-web-model/resolve/b134ee014d82dbf0dfb6c8405ecc3ffca4b0d306";
// SHA-256 digests and lengths from the pinned repositories' LFS manifests.
export const models = new Map([
  ["nsfw-anime-xl-x1280.onnx", [detector, 251847619, "bb69045aea49019d1b5e6e97e2236de78b462d72e4e8ff4ea9bc6c42e832204f"]],
  ["vision_encoder.onnx", [sam, 109497134, "98311f41182f40c57cac2522180fff34b53931ce981412ddd8643ec27fb830e3"]],
  ["mask_decoder.onnx", [sam, 17800545, "6e75023b52586314ab1dcf5a49fb9731a983ffe2b7b2a419bd42cd2b2e77effa"]],
  ["memory_attention.onnx", [sam, 32364264, "afd5045a8fe48628d4da49a82b77351a43f7554f1f101a5052ab74aae69e3737"]],
  ["memory_encoder.onnx", [sam, 5586836, "3a97e8ba25180b39e938ab52a0c4d085007b25f3e919f5672d4ecbcdd2ab9ee3"]],
]);

const root = fileURLToPath(new URL("../../", import.meta.url));
const cache = path.join(root, "models/cache");
const pending = new Map();
const verified = new Map();

async function valid(file, length, digest) {
  const info = await stat(file).catch(() => null);
  if (info?.size !== length) return false;
  if (verified.get(file) === info.mtimeMs) return true;
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  if (hash.digest("hex") !== digest) return false;
  verified.set(file, info.mtimeMs);
  return true;
}

async function prepare(name, offline) {
  const [repo, length, digest] = models.get(name);
  const destination = path.join(cache, name);
  for (const file of [path.join(root, "models", name), path.join(root, "public/models", name), destination]) {
    if (await valid(file, length, digest)) return file;
  }
  if (offline) throw new Error("Missing local model: " + name);
  await mkdir(cache, { recursive: true });
  const temporary = destination + "." + randomUUID() + ".part";
  try {
    const response = await fetch("https://huggingface.co/" + repo + "/" + name, { signal: AbortSignal.timeout(300000) });
    if (!response.ok) throw new Error(name + " HTTP " + response.status);
    await pipeline(response.body, createWriteStream(temporary, { flags: "wx" }));
    if (!await valid(temporary, length, digest)) throw new Error("Invalid model: " + name);
    await rename(temporary, destination);
    verified.set(destination, verified.get(temporary));
    return destination;
  } finally {
    verified.delete(temporary);
    await rm(temporary, { force: true });
  }
}

export function localModel(name, offline = false) {
  if (!models.has(name)) throw new Error("Unknown model");
  if (!pending.has(name)) pending.set(name, prepare(name, offline).finally(() => pending.delete(name)));
  return pending.get(name);
}

export async function serveModel(name, response, offline = false) {
  if (!models.has(name)) return response.writeHead(404).end();
  const file = await localModel(name, offline);
  if (response.destroyed) return;
  response.writeHead(200, { "content-type": "application/octet-stream", "content-length": models.get(name)[1] });
  createReadStream(file).on("error", error => response.destroy(error)).pipe(response);
}
