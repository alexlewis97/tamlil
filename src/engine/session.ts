import { cachedBuffer, gunzip, relaxedSimdSupported } from "./audio";
import { BUNDLED_LANGS, MODEL_OF } from "../languages";
import type { Word } from "../captions";

export type EngineMode = "relaxed" | "simd";

type Listener = (msg: Record<string, unknown>) => void;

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

  on(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(msg: Record<string, unknown>) {
    for (const fn of this.listeners) fn(msg);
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
    const vad = await gunzip(vadGz);
    const para = await gunzip(paraGz);
    const lidModel = await gunzip(lidGz);

    this.worker = new Worker("/workers/asr-worker.js");
    this.worker.onmessage = (ev) => this.emit(ev.data);
    const lidWasm = wasm.slice(0);
    this.worker.postMessage({ type: "init", wasm, vad, para }, [wasm, vad, para]);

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

    await new Promise<void>((resolve, reject) => {
      const off = this.on((m) => {
        if (m.type === "ready") {
          this.ready = true;
          off();
          resolve();
        } else if (m.type === "error") {
          off();
          reject(new Error(String(m.text)));
        }
      });
    });
  }

  async loadPack(file: string, onProgress?: (got: number, total: number) => void) {
    if (this.loaded.has(file)) return 0;
    const gz = await cachedBuffer(`/models/${file}.gz`, onProgress);
    const buf = await gunzip(gz);
    const t0 = performance.now();
    await new Promise<void>((resolve, reject) => {
      const off = this.on((m) => {
        if (m.type === "loaded" && m.file === file) {
          off();
          resolve();
        } else if (m.type === "error") {
          off();
          reject(new Error(String(m.text)));
        }
      });
      this.worker!.postMessage({ type: "model", file, buf }, [buf]);
    });
    this.loaded.add(file);
    return performance.now() - t0;
  }

  transcribeFile(file: string, lang: string, pcm: Float32Array): Promise<{ words: Word[]; lang: string; rtf: number; inferMs: number }> {
    const words: Word[] = [];
    return new Promise((resolve, reject) => {
      const off = this.on((m) => {
        if (m.type === "events") {
          for (const e of m.ev as { type: string; words?: Word[] }[]) {
            if (e.type === "commit" && e.words) words.push(...e.words);
            if (e.type === "replace" && e.words) {
              words.length = 0;
              words.push(...e.words);
            }
          }
        } else if (m.type === "progress") {
          this.emit({ type: "ui-progress", done: m.done });
        } else if (m.type === "filedone") {
          off();
          resolve({ words, lang: String(m.lang || lang), rtf: Number(m.rtf), inferMs: Number(m.inferMs) });
        } else if (m.type === "error") {
          off();
          reject(new Error(String(m.text)));
        }
      });
      this.worker!.postMessage({ type: "file", file, x: pcm, lang }, [pcm.buffer]);
    });
  }

  startLive(file: string, lang: string) {
    this.worker!.postMessage({ type: "start", file, lang });
  }

  pushLive(pcm: Float32Array) {
    this.worker!.postMessage({ type: "audio", x: pcm }, [pcm.buffer]);
  }

  stopLive() {
    this.worker!.postMessage({ type: "stop" });
  }

  replay(file: string, lang: string, chunks: Float32Array[], finish: boolean) {
    this.worker!.postMessage({ type: "replay", file, lang, chunks, finish });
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

export function decodeInWorker(buffer: ArrayBuffer): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/decode.worker.ts", import.meta.url), { type: "module" });
    const id = 1;
    worker.onmessage = (ev) => {
      worker.terminate();
      if (ev.data.error) reject(new Error(ev.data.error));
      else resolve(ev.data.pcm as Float32Array);
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(err);
    };
    worker.postMessage({ id, buffer }, [buffer]);
  });
}

export async function decodeAudio(buffer: ArrayBuffer): Promise<Float32Array> {
  try {
    return await decodeInWorker(buffer.slice(0));
  } catch {
    const probe = new OfflineAudioContext(1, 1, 16000);
    const decoded = await probe.decodeAudioData(buffer.slice(0));
    const frames = Math.max(1, Math.ceil(decoded.duration * 16000));
    const offline = new OfflineAudioContext(1, frames, 16000);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0).slice();
  }
}
