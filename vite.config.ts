import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** ONNX Runtime imports its WASM glue from /ort/. Vite must serve that file as a static asset. */
function serveOrt(): Plugin {
  return {
    name: "serve-ort",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split("?")[0] || "";
        if (!url.startsWith("/ort/")) return next();
        try {
          const body = readFileSync(join(process.cwd(), "public", url));
          res.statusCode = 200;
          res.setHeader("Content-Type", url.endsWith(".wasm") ? "application/wasm" : "text/javascript");
          res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
          res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
          res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
          res.end(body);
        } catch {
          next();
        }
      });
    },
  };
}

const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export default defineConfig({
  plugins: [serveOrt(), react()],
  worker: { format: "es" },
  server: { headers: isolation },
  preview: { headers: isolation },
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
  },
});
