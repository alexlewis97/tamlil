/* TinyLID worker. Adapted from the official dkaraush/tinyasr web demo (Apache-2.0). */
let MEM, ex, h, n;
const mem = () => new Uint8Array(MEM.buffer);
function str(p) {
  if (!p) return null;
  const m = mem();
  let e = p;
  while (m[e]) e++;
  return new TextDecoder().decode(m.slice(p, e));
}
function instantiate(wasmBuf) {
  const now = () => performance.now() / 1000;
  const inst = new WebAssembly.Instance(new WebAssembly.Module(wasmBuf), { env: { now } }).exports;
  MEM = inst.memory;
  return inst;
}

onmessage = (ev) => {
  const m = ev.data;
  try {
    if (m.type === "init") {
      ex = instantiate(m.wasm);
      const b = new Uint8Array(m.model), p = ex.tinylid_alloc(b.length);
      mem().set(b, p);
      h = ex.tinylid_load(p, b.length);
      ex.tinylid_dealloc(p, b.length);
      if (!h) throw new Error("tinylid_load failed");
      n = ex.tinylid_num_languages(h);
      const langs = [];
      for (let i = 0; i < n; i++) langs.push(str(ex.tinylid_language(h, i)));
      postMessage({ type: "ready", langs });
    } else if (m.type === "predict") {
      const a = ex.tinylid_alloc(m.x.length * 4), o = ex.tinylid_alloc(n * 4);
      new Float32Array(MEM.buffer, a, m.x.length).set(m.x);
      const rc = ex.tinylid_predict(h, a, m.x.length, 16000, 0, o);
      const probs = new Float32Array(MEM.buffer, o, n).slice();
      ex.tinylid_dealloc(a, m.x.length * 4);
      ex.tinylid_dealloc(o, n * 4);
      postMessage({ type: "probs", id: m.id, probs: rc === 0 ? probs : null });
    }
  } catch (err) {
    postMessage({ type: "error", text: String(err && err.stack || err) });
  }
};
