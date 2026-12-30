#!/usr/bin/env node
/**
 * Build an offline npm cache tarball from the current lockfile.
 * On an air-gapped machine:
 *   mkdir -p vendor && tar -xzf npm-cache.tar.gz -C vendor
 *   npm ci --offline --cache vendor/npm-cache
 */
import { mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cache = join(root, "vendor/npm-cache");
rmSync(cache, { recursive: true, force: true });
mkdirSync(cache, { recursive: true });

const ci = spawnSync("npm", ["ci", "--cache", cache, "--ignore-scripts"], {
  cwd: root,
  stdio: "inherit",
});
if (ci.status) process.exit(ci.status ?? 1);

const tar = spawnSync("tar", ["-czf", join(root, "vendor/npm-cache.tar.gz"), "-C", join(root, "vendor"), "npm-cache"], {
  stdio: "inherit",
});
if (tar.status) process.exit(tar.status ?? 1);
console.log("wrote vendor/npm-cache.tar.gz");
