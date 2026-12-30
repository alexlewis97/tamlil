import { cachedBuffer, gunzip, relaxedSimdSupported } from "./audio";
import { BUNDLED_LANGS, MODEL_OF } from "../languages";
import type { Word } from "../captions";
import { asrWorkerCount, mergeChunkWords, planChunks, type AudioChunk } from "./chunks";

export type EngineMode = "relaxed" | "simd";

type Listener = (msg: Record<string, unknown>) => void;

type FileResult = { words: Word[]; lang: string; rtf: number; inferMs: number; workers: number };

export class TinySession {
  worker: Worker | null = null;
  lid: Worker | null = null;
  lidLangs: string[] = [];
  mode: EngineMode = "simd";
  ready = false;
  loaded = new Set<string>();
  private lidSeq = 0;
  private lidWait = new Map<number, (probs: Float32Array | null) => void>();
  private listeners = new Set<Listener>();
  private pool: Worker[] = [];
  private wasm: ArrayBuffer | null = null;
  private vad: ArrayBuffer | null = null;
  private para: ArrayBuffer | null = null;
  private packs = new Map<string, ArrayBuffer>();
  private jobs = new Map<Worker, (msg: Record<string, unknown>) => void>();
  private workerLoaded = new Map<Worker, Set<string>>();
  private generation = 0;

  on(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(msg: Record<string, unknown>) {
    for (const fn of this.listeners) fn(msg);
  }

  private attach(worker: Worker) {
    worker.onmessage = (ev) => {
      const job = this.jobs.get(worker);
      if (job) job(ev.data);
      else this.emit(ev.data);
    };
  }

  private initWorker(worker: Worker): Promise<void> {
    const wasm = this.wasm!.slice(0);
    const vad = this.vad!.slice(0);
    const para = this.para!.slice(0);
    return new Promise((resolve, reject) => {
      const onMsg = (ev: MessageEvent) => {
        if (ev.data.type === "ready") {
          worker.removeEventListener("message", onMsg);
          this.attach(worker);
          resolve();
        } else if (ev.data.type === "error") {
          worker.removeEventListener("message", onMsg);
          reject(new Error(String(ev.data.text)));
        }
      };
      worker.addEventListener("message", onMsg);
      worker.postMessage({ type: "init", wasm, vad, para }, [wasm, vad, para]);
    });
  }

  private loadInto(worker: Worker, file: string, buf: ArrayBuffer): Promise<void> {
    const copy = buf.slice(0);
    return new Promise((resolve, reject) => {
      this.jobs.set(worker, (m) => {
        if (m.type === "loaded" && m.file === file) {
          this.jobs.delete(worker);
          const have = this.workerLoaded.get(worker) || new Set<string>();
          have.add(file);
          this.workerLoaded.set(worker, have);
          resolve();
        } else if (m.type === "error") {
          this.jobs.delete(worker);
          reject(new Error(String(m.text)));
        }
      });
      worker.postMessage({ type: "model", file, buf: copy }, [copy]);
    });
  }

  async boot(onStatus?: (text: string) => void) {
    const forced = new URLSearchParams(location.search).get("wasm");
    const relaxed = forced === "simd" ? false : forced === "relaxed" ? true : relaxedSimdSupported();
    this.mode = relaxed ? "relaxed" : "simd";
    const wasmUrl = relaxed ? "/wasm/tinyasr-relaxed.wasm" : "/wasm/tinyasr.wasm";
    onStatus?.(wasmUrl);
    const [wasm, vadGz, paraGz, lidGz] = await Promise.all([
      cachedBuffer(wasmUrl),
      cachedBuffer("/models/silero_vad.onnx.gz"),
      cachedBuffer("/models/tinypar.tpar.gz"),
      cachedBuffer("/models/tinylid.bin.gz"),
    ]);
    this.wasm = wasm;
    this.vad = await gunzip(vadGz);
    this.para = await gunzip(paraGz);
    const lidModel = await gunzip(lidGz);

    const worker = new Worker("/workers/asr-worker.js");
    await this.initWorker(worker);
    this.worker = worker;
    this.pool = [worker];
    this.ready = true;

    const lidWasm = wasm.slice(0);
    this.lid = new Worker("/workers/lid-worker.js");
    this.lid.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === "ready") this.lidLangs = m.langs;
      else if (m.type === "probs") {
        this.lidWait.get(m.id)?.(m.probs);
        this.lidWait.delete(m.id);
      }
    };
    this.lid.postMessage({ type: "init", wasm: lidWasm, model: lidModel }, [lidWasm, lidModel]);
  }

  private async ensurePool(count: number) {
    while (this.pool.length < count) {
      const worker = new Worker("/workers/asr-worker.js");
      await this.initWorker(worker);
      for (const [file, buf] of this.packs) await this.loadInto(worker, file, buf);
      this.pool.push(worker);
    }
  }

  async loadPack(file: string, onProgress?: (got: number, total: number) => void) {
    if (this.loaded.has(file)) return 0;
    const gz = await cachedBuffer(`/models/${file}.gz`, onProgress);
    const buf = await gunzip(gz);
    this.packs.set(file, buf);
    const t0 = performance.now();
    await this.loadInto(this.pool[0], file, buf);
    this.loaded.add(file);
    return performance.now() - t0;
  }

  private runChunk(worker: Worker, file: string, lang: string, pcm: Float32Array, chunk: AudioChunk, generation: number, onUpdate: () => void, bucket: { words: Word[]; done: number; lang: string }) {
    const copy = pcm.slice(chunk.start, chunk.end);
    return new Promise<void>((resolve, reject) => {
      this.jobs.set(worker, (m) => {
        if (generation !== this.generation) return;
        if (m.type === "events") {
          for (const e of m.ev as { type: string; words?: Word[] }[]) {
            if (e.type === "commit" && e.words) bucket.words.push(...e.words);
            if (e.type === "replace" && e.words) bucket.words = e.words.slice();
          }
          onUpdate();
        } else if (m.type === "progress") {
          bucket.done = Number(m.done) || 0;
          if (m.lang) bucket.lang = String(m.lang);
          onUpdate();
        } else if (m.type === "filedone") {
          bucket.done = 1;
          if (m.lang) bucket.lang = String(m.lang);
          this.jobs.delete(worker);
          onUpdate();
          resolve();
        } else if (m.type === "error") {
          this.jobs.delete(worker);
          reject(new Error(String(m.text)));
        }
      });
      worker.postMessage({ type: "file", file, x: copy, lang }, [copy.buffer]);
    });
  }

  async transcribeFile(file: string, lang: string, pcm: Float32Array): Promise<FileResult> {
    const durationSec = pcm.length / 16000;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const workers = asrWorkerCount(durationSec, navigator.hardwareConcurrency || 2, memory);
    await this.ensurePool(workers);
    const active = this.pool.slice(0, workers);
    const buf = this.packs.get(file);
    if (buf) {
      for (const worker of active) {
        if (!this.workerLoaded.get(worker)?.has(file)) await this.loadInto(worker, file, buf);
      }
    }
    const chunks = planChunks(pcm.length, active.length);
    const generation = ++this.generation;
    const buckets = chunks.map(() => ({ words: [] as Word[], done: 0, lang }));
    const t0 = performance.now();
    const publish = () => {
      const parts = chunks.map((chunk, i) => ({ chunk, words: buckets[i].words }));
      const words = mergeChunkWords(parts);
      let heard = 0;
      let total = 0;
      for (let i = 0; i < chunks.length; i++) {
        const span = chunks[i].end - chunks[i].start;
        heard += span * buckets[i].done;
        total += span;
      }
      this.emit({ type: "transcript", words });
      this.emit({ type: "ui-progress", done: total ? Math.min(1, heard / total) : 1 });
    };
    let next = 0;
    const workerLoop = async (worker: Worker) => {
      while (next < chunks.length) {
        const index = next++;
        await this.runChunk(worker, file, lang, pcm, chunks[index], generation, publish, buckets[index]);
      }
    };
    await Promise.all(active.slice(0, chunks.length).map((worker) => workerLoop(worker)));
    const words = mergeChunkWords(chunks.map((chunk, i) => ({ chunk, words: buckets[i].words })));
    const inferMs = performance.now() - t0;
    const detected = buckets.find((b) => b.lang)?.lang || lang;
    return { words, lang: detected, rtf: inferMs / 1000 / Math.max(durationSec, 0.001), inferMs, workers: chunks.length };
  }

  startLive(file: string, lang: string) {
    this.worker!.postMessage({ type: "start", file, lang });
  }

  pushLive(pcm: Float32Array) {
    this.worker!.postMessage({ type: "audio", x: pcm }, [pcm.buffer]);
  }

  stopLive(): Promise<void> {
    return new Promise((resolve) => {
      const off = this.on((m) => {
        if (m.type === "stopped") {
          off();
          resolve();
        }
      });
      this.worker!.postMessage({ type: "stop" });
    });
  }

  replay(file: string, lang: string, chunks: Float32Array[], finish: boolean) {
    this.worker!.postMessage({ type: "replay", file, lang, chunks, finish });
  }

  dispose() {
    this.generation += 1;
    for (const worker of this.pool) worker.terminate();
    this.pool = [];
    this.worker = null;
    this.lid?.terminate();
    this.lid = null;
    this.lidWait.clear();
    this.jobs.clear();
    this.workerLoaded.clear();
    this.listeners.clear();
    this.ready = false;
  }

  detect(pcm: Float32Array): Promise<{ lang: string; p: number } | null> {
    if (!this.lid || !this.lidLangs.length) return Promise.resolve(null);
    const id = ++this.lidSeq;
    return new Promise((resolve) => {
      this.lidWait.set(id, (probs) => {
        if (!probs) return resolve(null);
        let best = "";
        let bestP = 0;
        for (let i = 0; i < probs.length; i++) {
          const lang = this.lidLangs[i];
          if (!BUNDLED_LANGS.includes(lang) && lang !== "iw") continue;
          const code = lang === "iw" ? "he" : lang;
          if (probs[i] > bestP) {
            bestP = probs[i];
            best = code;
          }
        }
        resolve(best ? { lang: best, p: bestP } : null);
      });
      const copy = pcm.slice();
      this.lid!.postMessage({ type: "predict", id, x: copy }, [copy.buffer]);
    });
  }
}

export function packFor(lang: string): string | null {
  return MODEL_OF[lang] ?? null;
}

export function speechOnly(a: Float32Array): Float32Array {
  const hop = 480;
  const nf = Math.floor(a.length / hop);
  if (!nf) return a.subarray(0, 0);
  const db = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += a[i] * a[i];
    db[f] = 10 * Math.log10(e / hop + 1e-12);
  }
  const sorted = [...db].sort((x, y) => x - y);
  const floor = sorted[Math.floor(nf * 0.1)];
  const thr = Math.max(floor + 12, -55);
  const pad = Math.round(0.2 / 0.03);
  const keep = new Uint8Array(nf);
  for (let f = 0; f < nf; f++) if (db[f] > thr) {
    for (let g = Math.max(0, f - pad); g <= Math.min(nf - 1, f + pad); g++) keep[g] = 1;
  }
  const out = new Float32Array(keep.reduce((s, k) => s + k, 0) * hop);
  let o = 0;
  for (let f = 0; f < nf; f++) if (keep[f]) {
    out.set(a.subarray(f * hop, (f + 1) * hop), o);
    o += hop;
  }
  return out;
}

export type DecodedAudio = { pcm: Float32Array; decodeMs: number; resampleMs: number };

export function decodeInWorker(buffer: ArrayBuffer): Promise<DecodedAudio> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/decode.worker.ts", import.meta.url), { type: "module" });
    const id = 1;
    worker.onmessage = (ev) => {
      worker.terminate();
      if (ev.data.error) reject(new Error(ev.data.error));
      else resolve({ pcm: ev.data.pcm as Float32Array, decodeMs: Number(ev.data.decodeMs) || 0, resampleMs: Number(ev.data.resampleMs) || 0 });
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(err);
    };
    worker.postMessage({ id, buffer }, [buffer]);
  });
}

export async function decodeAudio(buffer: ArrayBuffer): Promise<DecodedAudio> {
  try {
    return await decodeInWorker(buffer.slice(0));
  } catch {
    const t0 = performance.now();
    const probe = new OfflineAudioContext(1, 1, 16000);
    const decoded = await probe.decodeAudioData(buffer.slice(0));
    const t1 = performance.now();
    const frames = Math.max(1, Math.ceil(decoded.duration * 16000));
    const offline = new OfflineAudioContext(1, frames, 16000);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const rendered = await offline.startRendering();
    return { pcm: rendered.getChannelData(0).slice(), decodeMs: t1 - t0, resampleMs: performance.now() - t1 };
  }
}
