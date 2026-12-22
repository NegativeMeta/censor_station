import test from "node:test";
import assert from "node:assert/strict";

test("runtime defaults to local and resolves API URLs", async () => {
  const runtime = await import("../public/modules/runtime.js?local");
  assert.equal(runtime.appMode(), "local");
  assert.equal(runtime.isWebMode(), false);
  assert.equal(typeof runtime.desktop.detect, "function");
  assert.equal(runtime.apiUrl("/api/tracking"), "/api/tracking");
});

test("runtime honors web mode and an API base", async () => {
  globalThis.window = { CENSOR_STATION_CONFIG: { mode: "web", apiBase: "https://api.example.com/" } };
  const runtime = await import("../public/modules/runtime.js?web");
  assert.equal(runtime.appMode(), "web");
  assert.equal(runtime.isWebMode(), true);
  assert.equal(runtime.desktop, null);
  assert.equal(runtime.apiUrl("/api/tracking"), "https://api.example.com/api/tracking");
  delete globalThis.window;
});
