import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitFile } from "../scripts/split-file.mjs";

test("split parts concatenate back to the original bytes", () => {
  const dir = mkdtempSync(join(tmpdir(), "hakaldan-split-"));
  const whole = join(dir, "weights.bin");
  const bytes = Buffer.alloc(1000, 7);
  bytes[0] = 1;
  bytes[999] = 9;
  writeFileSync(whole, bytes);
  const parts = splitFile(whole, 400);
  assert.equal(parts, 3);
  const joined = Buffer.concat([0, 1, 2].map((i) => readFileSync(`${whole}.part${i}`)));
  assert.deepEqual(joined, bytes);
  rmSync(dir, { recursive: true, force: true });
});
