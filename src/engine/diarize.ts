import type { SpeakerSegment } from "../captions";

let worker: Worker | null = null;
let liveListener: ((segments: SpeakerSegment[]) => void) | null = null;

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("../workers/diar.worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (ev: MessageEvent) => {
      if (ev.data?.type === "live-segments") liveListener?.(ev.data.segments);
    });
  }
  return worker;
}

export function diarize(pcm: Float32Array, onProgress?: (done: number) => void): Promise<{ segments: SpeakerSegment[]; inferMs: number; initMs: number }> {
  const w = getWorker();
  const id = Date.now() + Math.random();
  const copy = pcm.slice();
  return new Promise((resolve, reject) => {
    const onMsg = (ev: MessageEvent) => {
      const m = ev.data;
      if (m.id !== id && m.type !== "error") return;
      if (m.type === "progress") onProgress?.(m.done);
      if (m.type === "done") {
        w.removeEventListener("message", onMsg);
        resolve({ segments: m.segments, inferMs: m.inferMs, initMs: m.initMs || 0 });
      } else if (m.type === "error") {
        w.removeEventListener("message", onMsg);
        reject(new Error(m.text));
      }
    };
    w.addEventListener("message", onMsg);
    w.postMessage({ type: "diarize", id, pcm: copy }, [copy.buffer]);
  });
}

export function startLiveDiarization(onSegments: (segments: SpeakerSegment[]) => void): Promise<{ initMs: number }> {
  const w = getWorker();
  const id = Date.now() + Math.random();
  liveListener = onSegments;
  return new Promise((resolve, reject) => {
    const onMsg = (ev: MessageEvent) => {
      const m = ev.data;
      if (m.id !== id && m.type !== "error") return;
      if (m.type === "live-ready") {
        w.removeEventListener("message", onMsg);
        resolve({ initMs: m.initMs || 0 });
      } else if (m.type === "error") {
        w.removeEventListener("message", onMsg);
        reject(new Error(m.text));
      }
    };
    w.addEventListener("message", onMsg);
    w.postMessage({ type: "live-start", id });
  });
}

export function pushLiveDiarization(pcm: Float32Array) {
  const copy = pcm.slice();
  getWorker().postMessage({ type: "live-audio", pcm: copy }, [copy.buffer]);
}

export function stopLiveDiarization(): Promise<{ segments: SpeakerSegment[]; inferMs: number }> {
  const w = getWorker();
  const id = Date.now() + Math.random();
  return new Promise((resolve, reject) => {
    const onMsg = (ev: MessageEvent) => {
      const m = ev.data;
      if (m.id !== id && m.type !== "error") return;
      if (m.type === "live-done") {
        w.removeEventListener("message", onMsg);
        liveListener = null;
        resolve({ segments: m.segments, inferMs: m.inferMs || 0 });
      } else if (m.type === "error") {
        w.removeEventListener("message", onMsg);
        liveListener = null;
        reject(new Error(m.text));
      }
    };
    w.addEventListener("message", onMsg);
    w.postMessage({ type: "live-stop", id });
  });
}
