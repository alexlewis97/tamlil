import { readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { HOST_LIMIT, HOST_PART, splitAndRemove } from "./split-file.mjs";

// onnxruntime-web loads its WASM from /ort/. Vite also emits a hashed copy
// into dist/assets, which the diarization worker does not request.
const assets = join("dist", "assets");
for (const name of readdirSync(assets)) {
  if (name.startsWith("ort-wasm-") && name.endsWith(".wasm")) {
    rmSync(join(assets, name));
  }
}

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      walk(path);
      continue;
    }
    if (/\.part\d+$/.test(name) || stat.size <= HOST_LIMIT) continue;
    const { size, parts } = splitAndRemove(path, HOST_PART);
    console.log("split", path, size, "into", parts, "parts");
  }
}

walk("dist");

for (const name of readdirSync("dist", { recursive: true })) {
  const path = join("dist", name);
  const stat = statSync(path);
  if (stat.isFile() && stat.size > 100 * 1024 * 1024) {
    throw new Error(`${path} is ${stat.size} bytes, over the 100 MB upload limit`);
  }
}
