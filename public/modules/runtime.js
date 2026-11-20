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
