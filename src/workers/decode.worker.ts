/// <reference lib="webworker" />

async function decodeTo16k(buffer: ArrayBuffer): Promise<Float32Array> {
  const probe = new OfflineAudioContext(1, 1, 16000);
  const decoded = await probe.decodeAudioData(buffer.slice(0));
  const frames = Math.max(1, Math.ceil(decoded.duration * 16000));
  const offline = new OfflineAudioContext(1, frames, 16000);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0).slice();
}

self.onmessage = async (ev: MessageEvent<{ id: number; buffer: ArrayBuffer }>) => {
  const { id, buffer } = ev.data;
  try {
    const pcm = await decodeTo16k(buffer);
    (self as unknown as Worker).postMessage({ id, pcm, duration: pcm.length / 16000 }, [pcm.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
