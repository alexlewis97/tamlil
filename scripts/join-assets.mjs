#!/usr/bin/env node
/**
 * Rebuild whole model files from the split parts committed to the repo.
 * Safe to run offline. Existing whole files are left untouched.
 */
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function joinParts(whole) {
  if (existsSync(whole) && statSync(whole).size > 0) return false;
  const dir = dirname(whole);
  const base = whole.slice(dir.length + 1);
  if (!existsSync(dir)) return false;
  const parts = readdirSync(dir)
    .filter((name) => name.startsWith(`${base}.part`) && /\.part\d+$/.test(name))
    .sort((a, b) => Number(a.slice(a.lastIndexOf("part") + 4)) - Number(b.slice(b.lastIndexOf("part") + 4)));
  if (!parts.length) return false;
  const out = openSync(whole, "w");
  const buf = Buffer.alloc(1024 * 1024);
  let total = 0;
  for (const name of parts) {
    const input = openSync(join(dir, name), "r");
    for (;;) {
      const got = readSync(input, buf, 0, buf.length, null);
      if (got <= 0) break;
      writeSync(out, buf, 0, got);
      total += got;
    }
    closeSync(input);
  }
  closeSync(out);
  console.log("joined", whole.replace(root + "/", ""), total, "from", parts.length, "parts");
  return true;
}

function walk(dir) {
  if (!existsSync(dir)) return;
  const names = readdirSync(dir);
  const wholes = new Set();
  for (const name of names) {
    const match = name.match(/^(.*)\.part\d+$/);
    if (match) wholes.add(match[1]);
  }
  for (const name of wholes) joinParts(join(dir, name));
  for (const name of names) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
  }
}

walk(join(root, "public"));
