import test from "node:test";
import assert from "node:assert/strict";
import { buildSubtitleCues, generateSRT, wrapSubtitleLines, assignSpeakers } from "../src/captions.ts";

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
