/// <reference lib="webworker" />
import * as ort from "onnxruntime-web";
import { StreamingDiarizer, type DiarizerSource } from "../diar/diarizer";
import { extractSegments } from "../diar/segments";
import type { CheckpointConfig } from "../diar/modelConfig";
import type { StreamingMode } from "../diar/modelConfig";

ort.env.wasm.wasmPaths = "/ort/";
const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 1 : 1;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(3, cores)) : 1;

type Engine = {
  diarizer: StreamingDiarizer;
  initMs: number;
};

let offline: Engine | null = null;
let live: Engine | null = null;
let liveProbabilities = new Float32Array(0);
let liveFrames = 0;
let liveSpeakers = 8;
let liveInferMs = 0;
let liveActive = false;
let liveEpoch = 0;
let livePending: Float32Array[] = [];
let livePump = Promise.resolve();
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
  const first = await fetchBinary(`${url}.part0`);
  if (!first) throw new Error(missing);
  const rest = await Promise.all([1, 2, 3, 4].map((i) => fetchBinary(`${url}.part${i}`)));
  const parts: ArrayBuffer[] = [first];
  for (const part of rest) {
    if (!part) break;
    parts.push(part);
  }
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
  if (!offline) {
    try {
      offline = await createEngine("/diar/model_quantized.onnx", "/diar/model_quantized.onnx_data", "offline");
    } catch {
      offline = await createEngine("/diar/model_q4.onnx", "/diar/model_q4.onnx_data", "offline");
    }
  }
  return offline;
}

async function ensureLive(): Promise<Engine> {
  if (!live) live = await createEngine("/diar/model_q4.onnx", "/diar/model_q4.onnx_data", "low_latency");
  return live;
}

function liveSegments() {
  const frameDurationSeconds = live?.diarizer.frameDurationSeconds || 0.01;
  return extractSegments(liveProbabilities, liveSpeakers, {
    threshold: 0.5,
    frameDurationSeconds,
    minDurationSeconds: 0.25,
  });
}

function takeLiveFrames(probabilities: Float32Array, numFrames: number, numSpeakers: number) {
  if (!numFrames) return;
  const next = new Float32Array(liveProbabilities.length + probabilities.length);
  next.set(liveProbabilities, 0);
  next.set(probabilities, liveProbabilities.length);
  liveProbabilities = next;
  liveFrames += numFrames;
  liveSpeakers = numSpeakers;
}

const LIVE_SLICE = 16000;

function takePending(limit = LIVE_SLICE): Float32Array | null {
  if (!livePending.length) return null;
  const available = livePending.reduce((sum, part) => sum + part.length, 0);
  const total = Math.min(limit, available);
  const pcm = new Float32Array(total);
  let offset = 0;
  while (offset < total && livePending.length) {
    const part = livePending[0];
    const need = total - offset;
    if (part.length <= need) {
      pcm.set(part, offset);
      offset += part.length;
      livePending.shift();
    } else {
      pcm.set(part.subarray(0, need), offset);
      livePending[0] = part.subarray(need);
      offset += need;
    }
  }
  return pcm;
}

async function pumpLive(epoch: number) {
  while (liveActive && epoch === liveEpoch) {
    const pcm = takePending();
    if (!pcm || !live) return;
    const t0 = performance.now();
    const out = await live.diarizer.push(pcm, () => liveActive && epoch === liveEpoch);
    const inferMs = performance.now() - t0;
    liveInferMs += inferMs;
    if (!liveActive || epoch !== liveEpoch || !live) return;
    takeLiveFrames(out.probabilities, out.numFrames, out.numSpeakers);
    if (out.numFrames) {
      self.postMessage({
        type: "live-segments",
        segments: liveSegments(),
        frames: liveFrames,
        inferMs,
        audioSec: liveFrames * live.diarizer.frameDurationSeconds,
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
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
    liveActive = false;
    livePending = [];
    liveEpoch += 1;
    await livePump;
    await releaseLive();
    const engine = await ensureLive();
    engine.diarizer.reset();
    liveProbabilities = new Float32Array(0);
    liveFrames = 0;
    liveSpeakers = engine.diarizer.numSpeakers;
    liveInferMs = 0;
    liveActive = true;
    self.postMessage({
      type: "live-ready",
      id: msg.id,
      initMs: engine.initMs,
      latencyMs: 1040,
    });
    return;
  }
  if (msg.type === "live-stop") {
    liveActive = false;
    livePending = [];
    liveEpoch += 1;
    await livePump;
    const segments = live ? liveSegments() : [];
    const inferMs = liveInferMs;
    await releaseLive();
    self.postMessage({ type: "live-done", id: msg.id, segments, inferMs, frames: liveFrames });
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
      self.postMessage({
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
    self.postMessage({ type: "done", id: msg.id, segments, inferMs, initMs, frames });
  }
}

self.onmessage = (ev: MessageEvent<{ type: string; id?: number; pcm?: Float32Array }>) => {
  const msg = ev.data;
  if (msg.type === "live-audio" && msg.pcm) {
    if (liveActive) {
      livePending.push(msg.pcm);
      const epoch = liveEpoch;
      livePump = livePump.then(() => pumpLive(epoch)).catch((err) => {
        self.postMessage({ type: "error", text: err instanceof Error ? err.message : String(err) });
      });
    }
    return;
  }
  chain = chain.then(() => handle(msg)).catch((err) => {
    self.postMessage({ type: "error", id: msg.id, text: err instanceof Error ? err.message : String(err) });
  });
};
