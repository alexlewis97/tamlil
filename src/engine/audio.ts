const CACHE = "hakaldan-models-v1";

export async function cachedBuffer(url: string, onProgress?: (got: number, total: number) => void): Promise<ArrayBuffer> {
  const cache = "caches" in window ? await caches.open(CACHE) : null;
  const hit = cache ? await cache.match(url) : undefined;
  const res = hit ?? await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  if (!hit && cache) await cache.put(url, res.clone());
  const total = Number(res.headers.get("content-length") || 0);
  if (!res.body || !onProgress) return res.arrayBuffer();
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(got, total || got);
  }
  const out = new Uint8Array(got);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out.buffer;
}

export async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

export async function clearModelCache(): Promise<void> {
  if ("caches" in window) {
    await caches.delete(CACHE);
    await caches.delete("tamlil-models-v1");
    await caches.delete("tamlil-shell-v1");
    await caches.delete("tamlil-shell-v2");
    await caches.delete("hakaldan-shell-v1");
    await caches.delete("hakaldan-shell-v2");
    await caches.delete("hakaldan-shell-v3");
    await caches.delete("hakaldan-shell-v4");
  }
}

const RELAXED_SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 44, 1, 42, 0, 253, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 253, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 253, 128, 2, 26, 11,
]);

export function relaxedSimdSupported(): boolean {
  try {
    return WebAssembly.validate(RELAXED_SIMD_PROBE);
  } catch {
    return false;
  }
}

export function wavBlob(chunks: Float32Array[]): Blob {
  const n = chunks.reduce((a, c) => a + c.length, 0);
  const b = new DataView(new ArrayBuffer(44 + 2 * n));
  const str = (o: number, t: string) => [...t].forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)));
  str(0, "RIFF");
  b.setUint32(4, 36 + 2 * n, true);
  str(8, "WAVEfmt ");
  b.setUint32(16, 16, true);
  b.setUint16(20, 1, true);
  b.setUint16(22, 1, true);
  b.setUint32(24, 16000, true);
  b.setUint32(28, 32000, true);
  b.setUint16(32, 2, true);
  b.setUint16(34, 16, true);
  str(36, "data");
  b.setUint32(40, 2 * n, true);
  let o = 44;
  for (const c of chunks) {
    for (const v of c) {
      b.setInt16(o, Math.max(-1, Math.min(1, v)) * 32767, true);
      o += 2;
    }
  }
  return new Blob([b], { type: "audio/wav" });
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(content: string, name: string, mime: string) {
  downloadBlob(new Blob([content], { type: mime }), name);
}
