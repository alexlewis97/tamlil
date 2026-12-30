import { closeSync, openSync, readSync, rmSync, statSync, writeSync } from "node:fs";

/** GitHub warns above 50 MB. Keep every committed part under 45 MiB. */
export const REPO_PART = 45 * 1024 * 1024;

/** Vercel rejects a single uploaded file over 100 MB. */
export const HOST_LIMIT = 90 * 1024 * 1024;
export const HOST_PART = 60 * 1024 * 1024;

export function splitFile(path, partSize) {
  const size = statSync(path).size;
  const input = openSync(path, "r");
  const buf = Buffer.alloc(partSize);
  let offset = 0;
  let index = 0;
  while (offset < size) {
    const want = Math.min(partSize, size - offset);
    const got = readSync(input, buf, 0, want, offset);
    if (got <= 0) break;
    const out = openSync(`${path}.part${index}`, "w");
    writeSync(out, buf, 0, got);
    closeSync(out);
    offset += got;
    index += 1;
  }
  closeSync(input);
  return index;
}

export function splitAndRemove(path, partSize) {
  const size = statSync(path).size;
  const parts = splitFile(path, partSize);
  rmSync(path);
  return { size, parts };
}
