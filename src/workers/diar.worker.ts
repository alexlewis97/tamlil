/// <reference lib="webworker" />
import * as ort from "onnxruntime-web";
import { StreamingDiarizer, type DiarizerSource } from "../diar/diarizer";
import { extractSegments } from "../diar/segments";
import type { CheckpointConfig } from "../diar/modelConfig";
import type { StreamingMode } from "../diar/modelConfig";

ort.env.wasm.wasmPaths = "/ort/";
const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 1 : 1;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(2, cores)) : 1;

type Engine = {
  diarizer: StreamingDiarizer;
  initMs: number;
};

let offline: Engine | null = null;
let live: Engine | null = null;
let liveParts: Float32Array[] = [];
let liveFrames = 0;
let liveSpeakers = 8;
let liveInferMs = 0;
let chain = Promise.resolve();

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

async function createEngine(graph: string, weights: string, mode: StreamingMode): Promise<Engine> {
  const t0 = performance.now();
  const [config, model, data] = await Promise.all([
    loadConfig(),
    fetchJoined(graph, "diarization graph missing"),
    fetchJoined(weights, "diarization weights missing"),
  ]);
  const source: DiarizerSource = {
    config,
    model: new Uint8Array(model),
    externalDataName: weights.split("/").pop() || "model.onnx_data",
    externalData: new Uint8Array(data),
  };
  let diarizer: StreamingDiarizer;
  try {
    diarizer = await StreamingDiarizer.create(source, { executionProvider: "wasm", streamingMode: mode });
  } catch (err) {
    if (ort.env.wasm.numThreads === 1) throw err;
    ort.env.wasm.numThreads = 1;
    diarizer = await StreamingDiarizer.create(source, { executionProvider: "wasm", streamingMode: mode });
  }
  return { diarizer, initMs: performance.now() - t0 };
}

async function ensureOffline(): Promise<Engine> {
  if (!offline) offline = await createEngine("/diar/model_quantized.onnx", "/diar/model_quantized.onnx_data", "offline");
  return offline;
}

async function ensureLive(): Promise<Engine> {
  if (!live) live = await createEngine("/diar/model_q4.onnx", "/diar/model_q4.onnx_data", "low_latency");
  return live;
}

function liveSegments() {
  const probabilities = new Float32Array(liveFrames * liveSpeakers);
  let cursor = 0;
  for (const part of liveParts) {
    probabilities.set(part, cursor);
    cursor += part.length;
  }
  const frameDurationSeconds = live?.diarizer.frameDurationSeconds || 0.01;
  return extractSegments(probabilities, liveSpeakers, {
    threshold: 0.5,
    frameDurationSeconds,
    minDurationSeconds: 0.25,
  });
}

function takeLiveFrames(probabilities: Float32Array, numFrames: number, numSpeakers: number) {
  if (!numFrames) return;
  liveParts.push(probabilities);
  liveFrames += numFrames;
  liveSpeakers = numSpeakers;
}

async function releaseLive() {
  if (!live) return;
  await live.diarizer.dispose();
  live = null;
}

async function handle(msg: { type: string; id?: number; pcm?: Float32Array }) {
  if (msg.type === "init") {
    await ensureOffline();
    return;
  }
  if (msg.type === "live-start") {
    const engine = await ensureLive();
    engine.diarizer.reset();
    liveParts = [];
    liveFrames = 0;
    liveSpeakers = engine.diarizer.numSpeakers;
    liveInferMs = 0;
    (self as unknown as Worker).postMessage({
      type: "live-ready",
      id: msg.id,
      initMs: engine.initMs,
      latencyMs: 1040,
    });
    return;
  }
  if (msg.type === "live-audio" && msg.pcm) {
    const engine = await ensureLive();
    const t0 = performance.now();
    const out = await engine.diarizer.push(msg.pcm);
    const inferMs = performance.now() - t0;
    liveInferMs += inferMs;
    takeLiveFrames(out.probabilities, out.numFrames, out.numSpeakers);
    if (out.numFrames) {
      (self as unknown as Worker).postMessage({
        type: "live-segments",
        id: msg.id,
        segments: liveSegments(),
        frames: liveFrames,
        inferMs,
        audioSec: liveFrames * engine.diarizer.frameDurationSeconds,
      });
    }
    return;
  }
  if (msg.type === "live-stop") {
    const engine = live;
    if (engine) {
      const tail = await engine.diarizer.flush();
      takeLiveFrames(tail.probabilities, tail.numFrames, tail.numSpeakers);
    }
    const segments = engine ? liveSegments() : [];
    const inferMs = liveInferMs;
    await releaseLive();
    (self as unknown as Worker).postMessage({ type: "live-done", id: msg.id, segments, inferMs, frames: liveFrames });
    return;
  }
  if (msg.type === "diarize" && msg.pcm) {
    const fresh = !offline;
    const engine = await ensureOffline();
    const initMs = fresh ? engine.initMs : 0;
    engine.diarizer.reset();
    const t0 = performance.now();
    const step = 16000 * 5;
    const parts: Float32Array[] = [];
    let frames = 0;
    let speakers = engine.diarizer.numSpeakers;
    for (let off = 0; off < msg.pcm.length; off += step) {
      const chunk = msg.pcm.subarray(off, Math.min(msg.pcm.length, off + step));
      const out = await engine.diarizer.push(chunk);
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
    const tail = await engine.diarizer.flush();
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
      frameDurationSeconds: engine.diarizer.frameDurationSeconds,
      minDurationSeconds: 0.25,
    });
    const inferMs = performance.now() - t0;
    (self as unknown as Worker).postMessage({ type: "done", id: msg.id, segments, inferMs, initMs, frames }, []);
  }
}

self.onmessage = (ev: MessageEvent<{ type: string; id?: number; pcm?: Float32Array }>) => {
  const msg = ev.data;
  chain = chain.then(() => handle(msg)).catch((err) => {
    (self as unknown as Worker).postMessage({ type: "error", id: msg.id, text: err instanceof Error ? err.message : String(err) });
  });
};
