/// <reference lib="webworker" />
import * as ort from "onnxruntime-web";
import { StreamingDiarizer, type DiarizerSource } from "../diar/diarizer";
import { extractSegments } from "../diar/segments";
import type { CheckpointConfig } from "../diar/modelConfig";

ort.env.wasm.wasmPaths = "/ort/";
const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 1 : 1;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(2, cores)) : 1;

let diarizer: StreamingDiarizer | null = null;
let lastInitMs = 0;

async function loadConfig(): Promise<CheckpointConfig> {
  const [model, processor] = await Promise.all([
    fetch("/diar/config.json").then((r) => r.json()),
    fetch("/diar/processor_config.json").then((r) => r.json()),
  ]);
  return { model, processor };
}

async function fetchBinary(url: string): Promise<ArrayBuffer | null> {
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const type = res.headers.get("content-type") || "";
  // vite preview answers a missing file with index.html and status 200.
  if (type.includes("text/html")) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength < 64) return null;
  return buf;
}

async function fetchJoined(url: string, missing: string): Promise<ArrayBuffer> {
  const whole = await fetchBinary(url);
  if (whole) return whole;
  const parts: ArrayBuffer[] = [];
  for (let i = 0; i < 32; i++) {
    const part = await fetchBinary(`${url}.part${i}`);
    if (!part) break;
    parts.push(part);
  }
  if (!parts.length) throw new Error(missing);
  return new Blob(parts).arrayBuffer();
}

async function ensure(): Promise<StreamingDiarizer> {
  if (diarizer) return diarizer;
  const t0 = performance.now();
  const [config, model, data] = await Promise.all([
    loadConfig(),
    fetchJoined("/diar/model_quantized.onnx", "diarization graph missing"),
    fetchJoined("/diar/model_quantized.onnx_data", "diarization weights missing"),
  ]);
  const source: DiarizerSource = {
    config,
    model: new Uint8Array(model),
    externalDataName: "model_quantized.onnx_data",
    externalData: new Uint8Array(data),
  };
  try {
    diarizer = await StreamingDiarizer.create(source, { executionProvider: "wasm", streamingMode: "offline" });
  } catch (err) {
    if (ort.env.wasm.numThreads === 1) throw err;
    ort.env.wasm.numThreads = 1;
    diarizer = await StreamingDiarizer.create(source, { executionProvider: "wasm", streamingMode: "offline" });
  }
  lastInitMs = performance.now() - t0;
  (self as unknown as Worker).postMessage({ type: "ready", initMs: lastInitMs });
  return diarizer;
}

self.onmessage = async (ev: MessageEvent<{ type: string; id?: number; pcm?: Float32Array }>) => {
  const msg = ev.data;
  try {
    if (msg.type === "init") {
      await ensure();
      return;
    }
    if (msg.type === "diarize" && msg.pcm) {
      const fresh = !diarizer;
      const engine = await ensure();
      const initMs = fresh ? lastInitMs : 0;
      engine.reset();
      const t0 = performance.now();
      const step = 16000 * 5;
      const parts: Float32Array[] = [];
      let frames = 0;
      let speakers = engine.numSpeakers;
      for (let off = 0; off < msg.pcm.length; off += step) {
        const chunk = msg.pcm.subarray(off, Math.min(msg.pcm.length, off + step));
        const out = await engine.push(chunk);
        if (out.numFrames) {
          parts.push(out.probabilities);
          frames += out.numFrames;
          speakers = out.numSpeakers;
        }
        (self as unknown as Worker).postMessage({
          type: "progress",
          id: msg.id,
          done: Math.min(1, (off + chunk.length) / msg.pcm.length),
        });
      }
      const tail = await engine.flush();
      if (tail.numFrames) {
        parts.push(tail.probabilities);
        frames += tail.numFrames;
        speakers = tail.numSpeakers;
      }
      const probabilities = new Float32Array(frames * speakers);
      let cursor = 0;
      for (const part of parts) {
        probabilities.set(part, cursor);
        cursor += part.length;
      }
      const segments = extractSegments(probabilities, speakers, {
        threshold: 0.5,
        frameDurationSeconds: engine.frameDurationSeconds,
        minDurationSeconds: 0.25,
      });
      const inferMs = performance.now() - t0;
      (self as unknown as Worker).postMessage({ type: "done", id: msg.id, segments, inferMs, initMs, frames }, []);
    }
  } catch (err) {
    (self as unknown as Worker).postMessage({ type: "error", id: msg.id, text: err instanceof Error ? err.message : String(err) });
  }
};
