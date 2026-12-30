#!/usr/bin/env node
/**
 * Prepare the vendored runtime files.
 *
 * Default: join split weight files and copy the ONNX Runtime WASM from the
 * installed npm package. This path is fully offline.
 *
 * Pass --download to refresh models from their upstream hosts. That is only
 * for maintainers updating the vendored copies.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, createWriteStream } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const download = process.argv.includes("--download");
const all = process.argv.includes("--all");

const TINYASR_MODELS = [
  "he.tzf.gz",
  "en-ru-uk.tzf.gz",
  "silero_vad.onnx.gz",
  "tinylid.bin.gz",
  "tinypar.tpar.gz",
];

const ALL_PACKS = [
  "am.tzf.gz", "ar.tzf.gz", "be.tzf.gz", "bg-sr-hr-bs-sl-mk.tzf.gz", "bn.tzf.gz",
  "el.tzf.gz", "en-es-it-pt.tzf.gz", "en-fa.tzf.gz", "en-km.tzf.gz", "fa.tzf.gz",
  "fr-de.tzf.gz", "gu-bn-pa-si-or-as.tzf.gz", "hi-mr-ur.tzf.gz", "hu-fi-et.tzf.gz",
  "id-ms.tzf.gz", "ja.tzf.gz", "ka-hy.tzf.gz", "kk-ky.tzf.gz", "ko.tzf.gz", "ku.tzf.gz",
  "lt-lv.tzf.gz", "mn.tzf.gz", "my.tzf.gz", "nl-sv-no-da-is-af.tzf.gz", "pl-cs-sk.tzf.gz",
  "ro-sq.tzf.gz", "ta-te-kn-ml.tzf.gz", "tg.tzf.gz", "th-lo.tzf.gz", "tk.tzf.gz",
  "tr-az.tzf.gz", "tt-ba.tzf.gz", "uz.tzf.gz", "vi.tzf.gz", "yue.tzf.gz", "zh.tzf.gz",
];

const WASM = ["tinyasr.wasm", "tinyasr-relaxed.wasm"];

const DIAR = [
  ["config.json", "https://huggingface.co/onnx-community/Nemotron-3-Diarization-ONNX/resolve/main/config.json"],
  ["processor_config.json", "https://huggingface.co/onnx-community/Nemotron-3-Diarization-ONNX/resolve/main/processor_config.json"],
  ["model_quantized.onnx", "https://huggingface.co/onnx-community/Nemotron-3-Diarization-ONNX/resolve/main/onnx/model_quantized.onnx"],
  ["model_quantized.onnx_data", "https://huggingface.co/onnx-community/Nemotron-3-Diarization-ONNX/resolve/main/onnx/model_quantized.onnx_data"],
  ["model_q4.onnx", "https://huggingface.co/onnx-community/Nemotron-3-Diarization-ONNX/resolve/main/onnx/model_q4.onnx"],
  ["model_q4.onnx_data", "https://huggingface.co/onnx-community/Nemotron-3-Diarization-ONNX/resolve/main/onnx/model_q4.onnx_data"],
];

function ensure(dir) {
  mkdirSync(dir, { recursive: true });
}

async function downloadTo(url, dest) {
  ensure(dirname(dest));
  console.log("get", url);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  await pipeline(res.body, createWriteStream(dest));
  console.log("saved", dest.replace(root + "/", ""), statSync(dest).size);
}

function copyOrt() {
  const ortDist = join(root, "node_modules/onnxruntime-web/dist");
  const ortDir = join(root, "public/ort");
  ensure(ortDir);
  if (!existsSync(ortDist)) {
    if (existsSync(join(ortDir, "ort-wasm-simd-threaded.jsep.wasm"))) return;
    throw new Error("onnxruntime-web is not installed, and public/ort is missing");
  }
  for (const name of readdirSync(ortDist)) {
    if (name === "ort-wasm-simd-threaded.jsep.mjs" || name === "ort-wasm-simd-threaded.jsep.wasm") {
      copyFileSync(join(ortDist, name), join(ortDir, name));
    }
  }
}

async function main() {
  spawnSync(process.execPath, [join(root, "scripts/join-assets.mjs")], { stdio: "inherit" });
  copyOrt();

  if (download) {
    const modelsDir = join(root, "public/models");
    const wasmDir = join(root, "public/wasm");
    const diarDir = join(root, "public/diar");
    ensure(modelsDir);
    ensure(wasmDir);
    ensure(diarDir);
    const packs = all ? [...TINYASR_MODELS, ...ALL_PACKS] : TINYASR_MODELS;
    for (const name of packs) {
      await downloadTo(`https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/${name}`, join(modelsDir, name));
    }
    for (const name of WASM) {
      await downloadTo(`https://github.com/dkaraush/tinyasr/raw/main/web/${name}`, join(wasmDir, name));
    }
    for (const [name, url] of DIAR) {
      await downloadTo(url, join(diarDir, name));
    }
    spawnSync(process.execPath, [join(root, "scripts/split-weights.mjs")], { stdio: "inherit" });
  }

  const check = spawnSync(process.execPath, [join(root, "scripts/check-assets.mjs")], { stdio: "inherit" });
  if (check.status) process.exit(check.status ?? 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
