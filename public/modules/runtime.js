const runtime = typeof window !== "undefined" ? window.CENSOR_STATION_CONFIG || {} : {};

export function appMode() {
  return runtime.mode === "web" ? "web" : "local";
}

export function isWebMode() {
  return appMode() === "web";
}

export function runtimeConfig() {
  return runtime;
}

export function apiUrl(path) {
  const base = String(runtime.apiBase || "").replace(/\/+$/, "");
  return base ? `${base}${path}` : path;
}

// A static deployment never issues requests to the local Python services.
function request(path, payload, options = {}) {
  return fetch(apiUrl("/api/" + path), {
    method: "POST",
    signal: options.signal,
    headers: { "content-type": "application/json", ...options.headers },
    body: JSON.stringify(payload),
  });
}

async function json(path, payload, options) {
  const response = await request(path, payload, options);
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.message || result.hint || path + " HTTP " + response.status);
  return result;
}

export const desktop = isWebMode() ? null : Object.freeze({
  folder: payload => json("folder", payload, { headers: { "x-censor-station": "folder-access" } }),
  extractStream: payload => request("gif/extract-stream", payload),
  extract: payload => json("gif/extract", payload),
  assemble: payload => json("gif/assemble", payload),
  detect: payload => json("detect", payload),
  optimize: payload => json("optimize", payload),
  unload: () => json("model/unload", {}, { signal: AbortSignal.timeout(10000) }),
});
