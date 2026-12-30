import { readdirSync, rmSync, statSync, openSync, readSync, writeSync, closeSync } from "node:fs";
import { join } from "node:path";

// onnxruntime-web loads its WASM from /ort/. Vite also emits a hashed copy
// into dist/assets, which the diarization worker does not request.
const assets = join("dist", "assets");
for (const name of readdirSync(assets)) {
  if (name.startsWith("ort-wasm-") && name.endsWith(".wasm")) {
    rmSync(join(assets, name));
  }
}

// Vercel rejects a single uploaded file over 100 MB. Split anything over
// 90 MiB into 60 MiB parts named file.part0, file.part1, ...
const LIMIT = 90 * 1024 * 1024;
const PART = 60 * 1024 * 1024;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      walk(path);
      continue;
    }
    if (/\.part\d+$/.test(name) || stat.size <= LIMIT) continue;
    splitFile(path, stat.size);
  }
}

function splitFile(path, size) {
  const input = openSync(path, "r");
  const buf = Buffer.alloc(PART);
  let offset = 0;
  let index = 0;
  while (offset < size) {
    const want = Math.min(PART, size - offset);
    const got = readSync(input, buf, 0, want, offset);
    if (got <= 0) break;
    const out = openSync(`${path}.part${index}`, "w");
    writeSync(out, buf, 0, got);
    closeSync(out);
    offset += got;
    index += 1;
  }
  closeSync(input);
  rmSync(path);
  console.log("split", path, size, "into", index, "parts");
}

walk("dist");

for (const name of readdirSync("dist", { recursive: true })) {
  const path = join("dist", name);
  const stat = statSync(path);
  if (stat.isFile() && stat.size > 100 * 1024 * 1024) {
    throw new Error(`${path} is ${stat.size} bytes, over the 100 MB upload limit`);
  }
}
