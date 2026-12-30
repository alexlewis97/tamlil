import test from "node:test";
import assert from "node:assert/strict";
import { extractSegments } from "../src/diar/segments.ts";
import { latencyMs, chunkSizesFor, type CheckpointConfig } from "../src/diar/modelConfig.ts";
import { readFileSync } from "node:fs";

test("extracts speaker segments and drops short flicker", () => {
  const speakers = 2;
  const frames = 20;
  const probabilities = new Float32Array(frames * speakers);
  for (let i = 0; i < 8; i++) probabilities[i * speakers] = 0.9;
  probabilities[10 * speakers + 1] = 0.95;
  for (let i = 12; i < 20; i++) probabilities[i * speakers + 1] = 0.8;
  const segments = extractSegments(probabilities, speakers, {
    threshold: 0.5,
    frameDurationSeconds: 0.01,
    minDurationSeconds: 0.05,
  });
  assert.equal(segments.length, 2);
  assert.equal(segments[0].speaker, 0);
  assert.equal(segments[1].speaker, 1);
  assert.ok(segments[0].end - segments[0].start >= 0.07);
});

test("low-latency streaming waits for chunk plus look-ahead", () => {
  const config = {
    model: JSON.parse(readFileSync(new URL("../public/diar/config.json", import.meta.url), "utf8")),
    processor: JSON.parse(readFileSync(new URL("../public/diar/processor_config.json", import.meta.url), "utf8")),
  } as CheckpointConfig;
  assert.deepEqual(chunkSizesFor(config, "low_latency"), [9, 4]);
  assert.equal(latencyMs(config, "low_latency"), 1040);
  assert.deepEqual(chunkSizesFor(config, "offline"), [340, 40]);
});
