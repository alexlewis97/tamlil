import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

// onnxruntime-web loads its WASM from /ort/. Vite also emits a hashed copy
// into dist/assets, which the diarization worker does not request.
const assets = join("dist", "assets");
for (const name of readdirSync(assets)) {
  if (name.startsWith("ort-wasm-") && name.endsWith(".wasm")) {
    rmSync(join(assets, name));
  }
}
