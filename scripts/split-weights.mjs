#!/usr/bin/env node
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REPO_PART, splitFile } from "./split-file.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  "public/diar/model_quantized.onnx_data",
  "public/diar/model_q4.onnx_data",
];

for (const rel of files) {
  const path = join(root, rel);
  if (!existsSync(path)) {
    console.log("skip missing", rel);
    continue;
  }
  const size = statSync(path).size;
  if (size < 50 * 1000 * 1000) {
    console.log("keep whole", rel, size);
    continue;
  }
  const parts = splitFile(path, REPO_PART);
  console.log("split", rel, size, "into", parts, "parts");
}
