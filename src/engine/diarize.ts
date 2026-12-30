import type { SpeakerSegment } from "../captions";

type DiarizeResult = { segments: SpeakerSegment[]; inferMs: number; initMs: number };

type WorkerReply = {
  type: string;
  id?: number;
  text?: string;
  done?: number;
  segments?: SpeakerSegment[];
  inferMs?: number;
  initMs?: number;
};

let worker: Worker | null = null;
let liveListener: ((segments: SpeakerSegment[]) => void) | null = null;
let nextId = 1;

function fail(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("../workers/diar.worker.ts", import.meta.url), { type: "module" });
  worker.addEventListener("message", (ev: MessageEvent<WorkerReply>) => {
    if (ev.data?.type === "live-segments" && ev.data.segments) liveListener?.(ev.data.segments);
  });
  worker.addEventListener("error", (ev) => {
    console.error("diarization worker", ev.message);
  });
  return worker;
}

function request<T>(payload: Record<string, unknown>, transfer: Transferable[], match: string, read: (msg: WorkerReply) => T): Promise<T> {
  const w = getWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const onMsg = (ev: MessageEvent<WorkerReply>) => {
      const msg = ev.data;
      if (msg.id !== id) return;
      if (msg.type === "progress") return;
      if (msg.type === match) {
        w.removeEventListener("message", onMsg);
        resolve(read(msg));
      } else if (msg.type === "error") {
        w.removeEventListener("message", onMsg);
        reject(new Error(msg.text || "diarization failed"));
      }
    };
    w.addEventListener("message", onMsg);
    w.postMessage({ ...payload, id }, transfer);
  });
}

export function diarize(pcm: Float32Array, onProgress?: (done: number) => void): Promise<DiarizeResult> {
  const w = getWorker();
  const id = nextId++;
  const copy = pcm.slice();
  return new Promise((resolve, reject) => {
    const onMsg = (ev: MessageEvent<WorkerReply>) => {
      const msg = ev.data;
      if (msg.id !== id) return;
      if (msg.type === "progress") {
        onProgress?.(Number(msg.done) || 0);
        return;
      }
      if (msg.type === "done") {
        w.removeEventListener("message", onMsg);
        resolve({ segments: msg.segments || [], inferMs: msg.inferMs || 0, initMs: msg.initMs || 0 });
      } else if (msg.type === "error") {
        w.removeEventListener("message", onMsg);
        reject(new Error(msg.text || "diarization failed"));
      }
    };
    w.addEventListener("message", onMsg);
    w.postMessage({ type: "diarize", id, pcm: copy }, [copy.buffer]);
  });
}

export function startLiveDiarization(onSegments: (segments: SpeakerSegment[]) => void): Promise<{ initMs: number }> {
  liveListener = onSegments;
  return request({ type: "live-start" }, [], "live-ready", (msg) => ({ initMs: msg.initMs || 0 })).catch((err) => {
    liveListener = null;
    throw fail(err);
  });
}

export function pushLiveDiarization(pcm: Float32Array): void {
  const copy = pcm.slice();
  getWorker().postMessage({ type: "live-audio", pcm: copy }, [copy.buffer]);
}

export function stopLiveDiarization(): Promise<{ segments: SpeakerSegment[]; inferMs: number }> {
  return request({ type: "live-stop" }, [], "live-done", (msg) => ({
    segments: msg.segments || [],
    inferMs: msg.inferMs || 0,
  })).finally(() => {
    liveListener = null;
  });
}

export function disposeDiarization(): void {
  liveListener = null;
  worker?.terminate();
  worker = null;
}
