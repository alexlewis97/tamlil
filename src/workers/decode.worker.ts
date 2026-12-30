/// <reference lib="webworker" />

async function decodeTo16k(buffer: ArrayBuffer): Promise<{ pcm: Float32Array; decodeMs: number; resampleMs: number }> {
  const t0 = performance.now();
  const probe = new OfflineAudioContext(1, 1, 16000);
  const decoded = await probe.decodeAudioData(buffer.slice(0));
  const t1 = performance.now();
  const frames = Math.max(1, Math.ceil(decoded.duration * 16000));
  const offline = new OfflineAudioContext(1, frames, 16000);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();
  const t2 = performance.now();
  return { pcm: rendered.getChannelData(0).slice(), decodeMs: t1 - t0, resampleMs: t2 - t1 };
}

self.onmessage = async (ev: MessageEvent<{ id: number; buffer: ArrayBuffer }>) => {
  const { id, buffer } = ev.data;
  try {
    const result = await decodeTo16k(buffer);
    (self as unknown as Worker).postMessage({ id, ...result, duration: result.pcm.length / 16000 }, [result.pcm.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
