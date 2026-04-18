import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import glsl from "vite-plugin-glsl";
import path from "path";

// Vite dev server defaults to :5173 — aligned with config/app.toml [server].frontend_port.
// Override at the OS level via VITE_PORT if needed (e.g. CI conflict avoidance).
// Do NOT read port from TOML here; TOML loading happens at runtime inside the browser.

export default defineConfig({
  plugins: [
    react(),
    glsl({
      // GLSL files imported as strings; HMR supported for shader iteration.
      include: ["**/*.glsl", "**/*.vert", "**/*.frag"],
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  server: {
    port: Number(process.env["VITE_PORT"] ?? 5173),
    // Allow serving from the repo-level config/ directory so the browser can
    // fetch /config/*.toml at runtime via fetch('/config/app.toml').
    fs: {
      allow: [
        path.resolve(__dirname, "src"),
        path.resolve(__dirname, "public"),
        path.resolve(__dirname, "../config"),
      ],
    },
  },
  // publicDir is served as / — place silero_vad.onnx and config/*.toml symlinks here.
  // Actual ONNX weight lives at public/models/silero_vad.onnx (downloaded by fetch_models.py).
  publicDir: "public",
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: true,
  },
});
