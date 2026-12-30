#!/usr/bin/env node
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const required = [
  "public/wasm/tinyasr.wasm",
  "public/wasm/tinyasr-relaxed.wasm",
  "public/models/he.tzf.gz",
  "public/models/en-ru-uk.tzf.gz",
  "public/models/silero_vad.onnx.gz",
  "public/models/tinylid.bin.gz",
  "public/models/tinypar.tpar.gz",
  "public/diar/config.json",
  "public/diar/processor_config.json",
  "public/diar/model_quantized.onnx",
  "public/diar/model_q4.onnx",
  "public/ort/ort-wasm-simd-threaded.jsep.mjs",
  "public/ort/ort-wasm-simd-threaded.jsep.wasm",
  "public/fonts/Rubik-Variable.ttf",
  "public/fonts/InterVariable.ttf",
];

function present(rel) {
  const path = join(root, rel);
  if (existsSync(path) && statSync(path).size > 0) return true;
  return existsSync(`${path}.part0`) && statSync(`${path}.part0`).size > 0;
}

const missing = required.filter((rel) => !present(rel));
for (const rel of ["public/diar/model_quantized.onnx_data", "public/diar/model_q4.onnx_data"]) {
  if (!present(rel)) missing.push(rel);
}

if (missing.length) {
  console.error("Missing vendored assets:\n" + missing.map((rel) => `  ${rel}`).join("\n"));
  process.exit(1);
}

const limit = 50 * 1000 * 1000;
const skipWhole = new Set([
  "public/diar/model_quantized.onnx_data",
  "public/diar/model_q4.onnx_data",
]);

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      if (name === "node_modules" || name === "dist" || name === ".git" || name === "vendor") continue;
      walk(path);
      continue;
    }
    const rel = path.replace(root + "/", "");
    if (skipWhole.has(rel)) continue;
    if (stat.size >= limit) {
      throw new Error(`${rel} is ${stat.size} bytes; keep committed files under 50 MB`);
    }
  }
}

walk(root);
console.log("vendored assets present");
