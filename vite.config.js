import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { cpSync } from "node:fs";
import path from "node:path";

export default defineConfig({
  plugins: [preact(), {
    name: "editor-assets",
    apply: "build",
    writeBundle({ dir }) {
      const source = path.resolve("public");
      cpSync(source, dir, { recursive: true, filter: file => file !== path.join(source, "models") });
    },
  }],
  worker: { format: "es" },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:4173",
      "/models": "http://127.0.0.1:4173",
    },
  },
  build: {
    copyPublicDir: false,
    outDir: process.env.VITE_APP_MODE === "web" ? "dist-web" : "dist",
    emptyOutDir: true,
  },
});
