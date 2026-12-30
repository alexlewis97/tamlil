import test from "node:test";
import assert from "node:assert/strict";
import { buildSubtitleCues, generateSRT, wrapSubtitleLines, assignSpeakers, speakerTurns } from "../src/captions.ts";
import { asrWorkerCount, mergeChunkWords, planChunks } from "../src/engine/chunks.ts";

test("wraps a long line near 42 characters", () => {
  const text = "Welcome to the local transcript workbench running inside the browser";
  const wrapped = wrapSubtitleLines(text, 42);
  const lines = wrapped.split("\n");
  assert.equal(lines.length, 2);
  assert.ok(lines[0].length <= 42);
});

test("splits cues on sentence ends and pauses", () => {
  const cues = buildSubtitleCues([
    { text: "Hello", start: 0, end: 0.4 },
    { text: "there.", start: 0.4, end: 0.9 },
    { text: "Next", start: 2.0, end: 2.3 },
    { text: "line.", start: 2.3, end: 2.8 },
  ]);
  assert.ok(cues.length >= 2);
  const srt = generateSRT(cues);
  assert.match(srt, /-->/);
});

test("assigns speakers by overlap and numbers them from the first voice", () => {
  const words = assignSpeakers(
    [
      { text: "שלום", start: 0.2, end: 0.8 },
      { text: "hello", start: 1.2, end: 1.6 },
    ],
    [
      { speaker: 2, start: 0, end: 1 },
      { speaker: 5, start: 1, end: 2 },
    ],
  );
  assert.equal(words[0].speaker, 0);
  assert.equal(words[1].speaker, 1);
});

test("groups words into speaker turns", () => {
  const turns = speakerTurns([
    { text: "שלום", start: 0, end: 0.4, speaker: 0 },
    { text: "לך", start: 0.4, end: 0.7, speaker: 0 },
    { text: "hello", start: 1, end: 1.3, speaker: 1 },
  ]);
  assert.equal(turns.length, 2);
  assert.equal(turns[0].speaker, 0);
  assert.equal(turns[1].speaker, 1);
});

test("plans overlapping ASR chunks and keeps each word once", () => {
  assert.equal(asrWorkerCount(20, 8, 8), 1);
  assert.ok(asrWorkerCount(600, 4, 8) >= 2);
  const chunks = planChunks(16000 * 120, 3);
  assert.equal(chunks.length, 3);
  const words = mergeChunkWords(chunks.map((chunk) => ({
    chunk,
    words: [{ text: "x", start: (chunk.keepStart - chunk.start) / 16000 + 0.2, end: (chunk.keepStart - chunk.start) / 16000 + 0.5 }],
  })));
  assert.equal(words.length, 3);
  assert.ok(words[1].start > words[0].start);
});

test("puts speaker labels into subtitle exports", () => {
  const cues = buildSubtitleCues([
    { text: "Hello", start: 0, end: 0.4, speaker: 0 },
    { text: "there.", start: 0.4, end: 0.9, speaker: 0 },
    { text: "Next", start: 1.2, end: 1.5, speaker: 1 },
    { text: "line.", start: 1.5, end: 1.9, speaker: 1 },
  ]);
  const srt = generateSRT(cues, { 0: "דובר 1", 1: "דובר 2" });
  assert.match(srt, /דובר 1: Hello there\./);
  assert.match(srt, /דובר 2: Next line\./);
});
