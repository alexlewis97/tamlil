import type { Word } from "../captions";

export type AudioChunk = {
  index: number;
  start: number;
  end: number;
  keepStart: number;
  keepEnd: number;
};

const OVERLAP = 16000 * 2;
const MIN_CHUNK = 16000 * 30;

export function asrWorkerCount(durationSec: number, cores = 2, memoryGb?: number): number {
  const hardware = Math.max(1, Math.floor(cores) || 1);
  let n = hardware > 1 ? hardware - 1 : 1;
  if (memoryGb !== undefined && memoryGb <= 2) n = 1;
  else if (memoryGb !== undefined && memoryGb <= 4) n = Math.min(n, 2);
  n = Math.min(n, 4, Math.max(1, Math.floor(durationSec / 30)));
  return Math.max(1, n);
}

export function planChunks(length: number, workers: number): AudioChunk[] {
  const count = Math.max(1, Math.min(workers, Math.max(1, Math.floor(length / MIN_CHUNK) || 1)));
  if (count === 1 || length < MIN_CHUNK * 2) {
    return [{ index: 0, start: 0, end: length, keepStart: 0, keepEnd: length }];
  }
  const core = Math.ceil(length / count);
  const chunks: AudioChunk[] = [];
  for (let i = 0; i < count; i++) {
    const keepStart = i * core;
    const keepEnd = Math.min(length, (i + 1) * core);
    if (keepStart >= length) break;
    chunks.push({
      index: chunks.length,
      start: Math.max(0, keepStart - (i === 0 ? 0 : OVERLAP)),
      end: Math.min(length, keepEnd + (keepEnd < length ? OVERLAP : 0)),
      keepStart,
      keepEnd,
    });
  }
  return chunks;
}

export function shiftWords(words: Word[], offsetSec: number): Word[] {
  if (!offsetSec) return words;
  return words.map((word) => ({
    ...word,
    start: (Number(word.start) || 0) + offsetSec,
    end: (Number(word.end) || Number(word.start) || 0) + offsetSec,
  }));
}

export function keepChunkWords(words: Word[], chunk: AudioChunk, sampleRate = 16000): Word[] {
  const keepStart = chunk.keepStart / sampleRate;
  const keepEnd = chunk.keepEnd / sampleRate;
  const last = chunk.keepEnd >= chunk.end;
  return words.filter((word) => {
    const start = Number(word.start) || 0;
    const end = Number(word.end) || start;
    const mid = (start + end) / 2;
    return mid >= keepStart && (last ? mid <= keepEnd + 0.05 : mid < keepEnd);
  });
}

export function mergeChunkWords(parts: { chunk: AudioChunk; words: Word[] }[]): Word[] {
  const merged: Word[] = [];
  for (const part of [...parts].sort((a, b) => a.chunk.index - b.chunk.index)) {
    merged.push(...keepChunkWords(shiftWords(part.words, part.chunk.start / 16000), part.chunk));
  }
  return merged;
}
