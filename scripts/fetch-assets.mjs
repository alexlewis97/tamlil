#!/usr/bin/env node
/**
 * Vendor TinyASR WASM, language packs, and the Nemotron diarization ONNX files
 * into public/ so the built site serves them from its own origin.
 *
 * Default packs: Hebrew, and English/Russian/Ukrainian (one shared pack).
 * Pass --all to also fetch every other TinyASR language pack (~1.3 GB).
 * That full set is larger than Vercel's CLI upload limits, so the default
 * build stays deployable.
 */
import { createWriteStream, existsSync, mkdirSync, copyFileSync, statSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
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

async function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 0) {
    console.log("have", dest.replace(root + "/", ""));
    return;
  }
  ensure(dirname(dest));
  console.log("get", url);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  await pipeline(res.body, createWriteStream(dest));
  console.log("saved", dest.replace(root + "/", ""), statSync(dest).size);
}

function copyLocal(src, dest) {
  if (!existsSync(src)) return false;
  ensure(dirname(dest));
  if (existsSync(dest) && statSync(dest).size === statSync(src).size) return true;
  copyFileSync(src, dest);
  console.log("copy", dest.replace(root + "/", ""));
  return true;
}

async function main() {
  const modelsDir = join(root, "public/models");
  const wasmDir = join(root, "public/wasm");
  const diarDir = join(root, "public/diar");
  const ortDir = join(root, "public/ort");
  ensure(modelsDir);
  ensure(wasmDir);
  ensure(diarDir);
  ensure(ortDir);

  const packs = all ? [...TINYASR_MODELS, ...ALL_PACKS] : TINYASR_MODELS;
  for (const name of packs) {
    const dest = join(modelsDir, name);
    const local = join("/tmp/tinyasr-src/models", name);
    if (!copyLocal(local, dest)) {
      await download(`https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/${name}`, dest);
    }
  }

  for (const name of WASM) {
    const dest = join(wasmDir, name);
    const local = join("/tmp/tinyasr-src/web", name);
    if (!copyLocal(local, dest)) {
      await download(`https://github.com/dkaraush/tinyasr/raw/main/web/${name}`, dest);
    }
  }

  for (const [name, url] of DIAR) {
    const dest = join(diarDir, name);
    const local = join("/tmp/assets-dl", name);
    if (!copyLocal(local, dest)) await download(url, dest);
  }

  const ortDist = join(root, "node_modules/onnxruntime-web/dist");
  for (const name of readdirSync(ortDist)) {
    if (name === "ort-wasm-simd-threaded.jsep.mjs" || name === "ort-wasm-simd-threaded.jsep.wasm") {
      copyFileSync(join(ortDist, name), join(ortDir, name));
    }
  }
  console.log("assets ready");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
