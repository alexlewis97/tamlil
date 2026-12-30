import { useEffect, useMemo, useRef, useState } from "react";
import { STRINGS, type UiLang } from "./i18n";
import { LANGUAGES } from "./languages";
import {
  assignSpeakers,
  buildSubtitleCues,
  generateMarkdown,
  generatePlainText,
  generateSRT,
  generateVTT,
  type Word,
} from "./captions";
import { clearModelCache, downloadBlob, downloadText, wavBlob } from "./engine/audio";
import { diarize } from "./engine/diarize";
import { decodeAudio, packFor, speechOnly, TinySession } from "./engine/session";

const LANG_LABEL: Record<string, { he: string; en: string }> = {
  he: { he: "עברית", en: "Hebrew" },
  en: { he: "אנגלית", en: "English" },
  ru: { he: "רוסית", en: "Russian" },
  uk: { he: "אוקראינית", en: "Ukrainian" },
};

const SPEAKER_COLORS = ["#1d4e89", "#9a3412", "#166534", "#6b21a8", "#0f766e", "#9f1239", "#854d0e", "#1e3a8a"];

type Metrics = {
  mode?: string;
  bootMs?: number;
  packMs?: number;
  inferMs?: number;
  audioSec?: number;
  rtf?: number;
  diarInitMs?: number;
  diarInferMs?: number;
};

function publishMetrics(patch: Metrics) {
  const w = window as Window & { __tamlil?: Metrics };
  w.__tamlil = { ...(w.__tamlil || {}), ...patch };
}

function savedLang(): UiLang {
  const v = localStorage.getItem("tamlil.lang");
  return v === "en" ? "en" : "he";
}

export default function App() {
  const [ui, setUi] = useState<UiLang>(savedLang);
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "light");
  const t = STRINGS[ui];
  const session = useRef(new TinySession());
  const [status, setStatus] = useState(t.statusBoot);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(true);
  const [mode, setMode] = useState("");
  const [auto, setAuto] = useState(true);
  const [lang, setLang] = useState("he");
  const [diarOn, setDiarOn] = useState(false);
  const [words, setWords] = useState<Word[]>([]);
  const [tab, setTab] = useState<"transcript" | "subtitles">("transcript");
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaKind, setMediaKind] = useState<"audio" | "video">("audio");
  const [now, setNow] = useState(0);
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [recChunks, setRecChunks] = useState<Float32Array[]>([]);
  const [names, setNames] = useState<Record<number, string>>({});
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"home" | "langs" | "about">("home");
  const [toast, setToast] = useState("");
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const liveRef = useRef<{ stream: MediaStream; ctx: AudioContext; chunks: Float32Array[] } | null>(null);
  const sourceName = useRef("tamlil");

  useEffect(() => {
    document.documentElement.lang = ui;
    document.documentElement.dir = ui === "he" ? "rtl" : "ltr";
    localStorage.setItem("tamlil.lang", ui);
  }, [ui]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("tamlil.theme", theme);
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    const s = session.current;
    const off = s.on((m) => {
      if (m.type === "events") {
        setWords((prev) => {
          let next = m.reset ? [] : prev.slice();
          for (const e of m.ev as { type: string; words?: Word[]; open?: Word[]; tail?: Word[] }[]) {
            if (e.type === "commit" && e.words) next = next.concat(e.words);
            if (e.type === "replace" && e.words) next = e.words.slice();
            if (e.type === "partial") next = next.filter((w) => !(w as Word & { partial?: boolean }).partial).concat(
              [...(e.open || []), ...(e.tail || [])].map((w) => ({ ...w, partial: true } as Word)),
            );
          }
          return next;
        });
      }
      if (m.type === "ui-progress") setProgress(Number(m.done) || 0);
    });
    const bootStarted = performance.now();
    s.boot()
      .then(() => {
        if (cancelled) return;
        setMode(s.mode);
        publishMetrics({ mode: s.mode, bootMs: performance.now() - bootStarted });
        setBusy(false);
        setStatus(STRINGS[savedLang()].statusReady);
      })
      .catch((err) => {
        if (!cancelled) setStatus(String(err.message || err));
      });
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  const cues = useMemo(() => buildSubtitleCues(words.filter((w) => !(w as Word & { partial?: boolean }).partial)), [words]);
  const speakers = useMemo(() => [...new Set(words.map((w) => w.speaker).filter((n): n is number => n !== undefined))], [words]);

  function flash(text: string) {
    setToast(text);
    setTimeout(() => setToast(""), 1600);
  }

  async function runFile(file: File) {
    if (busy) return;
    setBusy(true);
    setWords([]);
    setProgress(0);
    setNames({});
    sourceName.current = file.name.replace(/\.[^.]+$/, "") || "tamlil";
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    const url = URL.createObjectURL(file);
    setMediaUrl(url);
    setMediaKind(file.type.startsWith("video") ? "video" : "audio");
    try {
      setStatus(t.statusDecode);
      const pcm = await decodeAudio(await file.arrayBuffer());
      let chosen = lang;
      if (auto) {
        setStatus(t.statusDetect);
        const speech = speechOnly(pcm);
        const clip = speech.length > 16000 * 20 ? speech.slice(0, 16000 * 20) : speech;
        const verdict = clip.length > 8000 ? await session.current.detect(clip) : null;
        if (verdict && verdict.p >= 0.4) chosen = verdict.lang;
        else chosen = "he";
        setLang(chosen);
      }
      const pack = packFor(chosen);
      if (!pack) {
        setStatus(t.packMissing);
        setBusy(false);
        return;
      }
      setStatus(`${t.statusLoad}…`);
      const packStarted = performance.now();
      await session.current.loadPack(pack, (got, total) => setProgress(total ? got / total : 0));
      const packMs = performance.now() - packStarted;
      setStatus(`${t.statusTranscribe}…`);
      setProgress(0);
      const result = await session.current.transcribeFile(pack, chosen, pcm.slice());
      let next = result.words;
      let diarInitMs = 0;
      let diarInferMs = 0;
      if (diarOn) {
        setStatus(`${t.statusDiarize}…`);
        const d = await diarize(pcm, (done) => setProgress(done));
        diarInitMs = d.initMs;
        diarInferMs = d.inferMs;
        next = assignSpeakers(next, d.segments);
      }
      publishMetrics({
        mode: session.current.mode,
        packMs,
        inferMs: result.inferMs,
        audioSec: pcm.length / 16000,
        rtf: result.rtf,
        diarInitMs,
        diarInferMs,
      });
      setWords(next);
      const speed = result.rtf > 0 ? (1 / result.rtf).toFixed(1) : "—";
      setStatus(next.length ? `${t.statusDone} · ${speed}× · ${LANG_LABEL[result.lang]?.[ui] || result.lang}` : t.noSpeech);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : t.decodeError);
    } finally {
      setBusy(false);
      setProgress(0);
    }
  }

  async function toggleRecord() {
    if (recording) {
      const live = liveRef.current;
      liveRef.current = null;
      setRecording(false);
      setLevel(0);
      live?.stream.getTracks().forEach((tr) => tr.stop());
      await live?.ctx.close();
      session.current.stopLive();
      const chunks = live?.chunks || [];
      setRecChunks(chunks);
      if (chunks.length) {
        const blob = wavBlob(chunks);
        if (mediaUrl) URL.revokeObjectURL(mediaUrl);
        setMediaUrl(URL.createObjectURL(blob));
        setMediaKind("audio");
        if (diarOn) {
          const pcm = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
          let o = 0;
          for (const c of chunks) {
            pcm.set(c, o);
            o += c.length;
          }
          try {
            setStatus(`${t.statusDiarize}…`);
            const d = await diarize(pcm);
            setWords((prev) => assignSpeakers(prev.filter((w) => !(w as Word & { partial?: boolean }).partial), d.segments));
          } catch (err) {
            setStatus(err instanceof Error ? err.message : String(err));
          }
        }
      }
      setBusy(false);
      setStatus(t.statusDone);
      return;
    }
    setBusy(true);
    setWords([]);
    setRecChunks([]);
    try {
      const chosen = auto ? "he" : lang;
      const pack = packFor(chosen);
      if (!pack) throw new Error(t.packMissing);
      await session.current.loadPack(pack);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ctx = new AudioContext();
      const proc = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}this.t=t-n;this.p=c[n-1];this.q=x[n-1];if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}registerProcessor("p",P)`;
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([proc], { type: "text/javascript" })));
      const src = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, "p");
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      src.connect(node);
      const chunks: Float32Array[] = [];
      liveRef.current = { stream, ctx, chunks };
      node.port.onmessage = (ev) => {
        const x = ev.data as Float32Array;
        chunks.push(x.slice());
        session.current.pushLive(x);
        const data = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
        setLevel(peak);
      };
      session.current.startLive(pack, chosen);
      if (ctx.state === "suspended") await ctx.resume();
      setRecording(true);
      setStatus(t.record);
    } catch (err) {
      setBusy(false);
      setStatus(`${t.micError}: ${err instanceof Error ? err.message : err}`);
    }
  }

  function seek(time: number) {
    const el = mediaRef.current;
    if (!el) return;
    el.currentTime = time;
    void el.play();
  }

  const filtered = LANGUAGES.filter((row) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${row.name} ${row.nameHe} ${row.codes} ${row.pack}`.toLowerCase().includes(q);
  });

  const exportNames = { ...names };
  for (const id of speakers) {
    if (!exportNames[id]) exportNames[id] = `${t.speaker} ${id + 1}`;
  }
  const plain = generatePlainText(words, exportNames);

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="mark">ת</span>
          <div>
            <strong>{t.brand}</strong>
            <span>{t.tagline}</span>
          </div>
        </div>
        <div className="top-actions">
          <button type="button" className="ghost" onClick={() => setUi(ui === "he" ? "en" : "he")}>{ui === "he" ? "EN" : "עב"}</button>
          <button type="button" className="ghost" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? "☀" : "☾"}</button>
        </div>
      </header>

      {view === "home" && (
        <main>
          <section className="hero">
            <p className="eyebrow">{mode === "relaxed" ? t.relaxed : mode === "simd" ? t.simd : ""}</p>
            <h1>{t.hero}</h1>
            <p className="lead">{t.heroSub}</p>
          </section>

          <section
            className="drop card"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files[0];
              if (file) void runFile(file);
            }}
          >
            <h2>{t.drop}</h2>
            <p>{t.dropHint}</p>
            <div className="drop-actions">
              <button type="button" className="primary" disabled={busy && !recording} onClick={() => fileRef.current?.click()}>{t.choose}</button>
              <button type="button" className={recording ? "danger" : "secondary"} disabled={busy && !recording} onClick={() => void toggleRecord()}>
                {recording ? t.stop : t.record}
              </button>
            </div>
            <input
              ref={fileRef}
              data-testid="file"
              type="file"
              accept="audio/*,video/*,.mp4,.mov,.webm,.mp3,.m4a,.wav,.ogg,.aac,.flac"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void runFile(file);
                e.target.value = "";
              }}
            />
            {recording && (
              <div className="meter" aria-label={t.level}>
                <span style={{ width: `${Math.round(level * 100)}%` }} />
              </div>
            )}
            <div className="controls">
              <label className="check">
                <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
                {t.auto}
              </label>
              <label>
                {t.language}
                <select value={lang} disabled={auto} onChange={(e) => setLang(e.target.value)}>
                  <option value="he">{t.hebrew}</option>
                  <option value="en">{t.english}</option>
                  <option value="ru">{t.russian}</option>
                  <option value="uk">{t.ukrainian}</option>
                </select>
              </label>
              <label className="check">
                <input data-testid="diarize" type="checkbox" checked={diarOn} onChange={(e) => setDiarOn(e.target.checked)} />
                {t.diarize}
              </label>
            </div>
            <p className="hint">{t.hebrewYes}</p>
            <p className="hint">{t.diarizeHint}</p>
            <div className="status" data-testid="status">{status}</div>
            {progress > 0 && <div className="bar"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>}
          </section>

          {mediaUrl && (
            <section className="card player">
              <video
                ref={mediaRef}
                data-testid="player"
                src={mediaUrl}
                controls
                playsInline
                className={mediaKind === "video" ? "video" : "audio"}
                onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
              />
            </section>
          )}

          <section className="card result">
            <div className="tabs">
              <button type="button" className={tab === "transcript" ? "on" : ""} onClick={() => setTab("transcript")}>{t.transcript}</button>
              <button type="button" className={tab === "subtitles" ? "on" : ""} onClick={() => setTab("subtitles")}>{t.subtitles}</button>
            </div>
            <div className="exports">
              <button type="button" disabled={!words.length} onClick={() => downloadText(generateSRT(cues, exportNames), `${sourceName.current}.srt`, "application/x-subrip")}>{t.srt}</button>
              <button type="button" disabled={!words.length} onClick={() => downloadText(generateVTT(cues, exportNames), `${sourceName.current}.vtt`, "text/vtt")}>{t.vtt}</button>
              <button type="button" disabled={!words.length} onClick={() => downloadText(generateMarkdown(cues, exportNames), `${sourceName.current}.md`, "text/markdown")}>{t.markdown}</button>
              <button type="button" data-testid="txt" disabled={!words.length} onClick={() => downloadText(plain, `${sourceName.current}.txt`, "text/plain")}>{t.text}</button>
              <button type="button" data-testid="copy" disabled={!words.length} onClick={() => { void navigator.clipboard.writeText(plain); flash(t.copied); }}>{t.copy}</button>
              <button type="button" disabled={!recChunks.length} onClick={() => downloadBlob(wavBlob(recChunks), "recording-16k.wav")}>{t.wav}</button>
              <button type="button" onClick={() => { setWords([]); setStatus(t.statusReady); }}>{t.clear}</button>
            </div>
            {speakers.length > 0 && (
              <div className="speakers">
                {speakers.map((id) => (
                  <label key={id}>
                    <i style={{ background: SPEAKER_COLORS[id % SPEAKER_COLORS.length] }} />
                    <input
                      aria-label={t.rename}
                      value={names[id] ?? `${t.speaker} ${id + 1}`}
                      onChange={(e) => setNames((prev) => ({ ...prev, [id]: e.target.value }))}
                    />
                  </label>
                ))}
              </div>
            )}
            {tab === "transcript" ? (
              <div className="transcript" data-testid="transcript" dir="auto">
                {words.length === 0 && <span className="empty">{t.empty}</span>}
                {words.map((w, i) => w.text === "\n" || w.text === "\n\n" ? <br key={i} /> : (
                  <span key={i}>
                    {i && !w.join ? " " : ""}
                    <button
                      type="button"
                      className={`word${now >= w.start && now < (w.end || w.start + 0.4) ? " now" : ""}`}
                      style={w.speaker !== undefined ? { color: SPEAKER_COLORS[w.speaker % SPEAKER_COLORS.length] } : undefined}
                      data-start={w.start}
                      onClick={() => seek(w.start)}
                    >
                      {w.text}
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <div className="cues" data-testid="cues">
                {cues.length === 0 && <span className="empty">{t.emptyCues}</span>}
                {cues.map((c, i) => (
                  <button type="button" key={i} className={`cue${now >= c.start && now < c.end ? " now" : ""}`} onClick={() => seek(c.start)}>
                    <span>{c.start.toFixed(1)}–{c.end.toFixed(1)}</span>
                    <strong>{c.speaker !== undefined ? `${exportNames[c.speaker]}: ` : ""}{c.plain}</strong>
                  </button>
                ))}
              </div>
            )}
            <p className="meta">{words.filter((w) => w.text !== "\n" && w.text !== "\n\n").length} {t.words} · {cues.length} {t.cues}</p>
          </section>

          <section className="section">
            <h2>{t.how}</h2>
            <div className="grid3">
              <article className="card"><b>01</b><h3>{t.how1}</h3><p>{t.how1d}</p></article>
              <article className="card"><b>02</b><h3>{t.how2}</h3><p>{t.how2d}</p></article>
              <article className="card"><b>03</b><h3>{t.how3}</h3><p>{t.how3d}</p></article>
            </div>
          </section>

          <section className="section">
            <h2>{t.specs}</h2>
            <div className="specs">
              <div className="card"><span>{t.specPack}</span><strong>{t.specPackV}</strong></div>
              <div className="card"><span>{t.specSpeed}</span><strong>{t.specSpeedV}</strong></div>
              <div className="card"><span>{t.specLangs}</span><strong>{t.specLangsV}</strong></div>
              <div className="card"><span>{t.specUpload}</span><strong>{t.specUploadV}</strong></div>
            </div>
          </section>
        </main>
      )}

      {view === "langs" && (
        <main className="section">
          <h1>{t.languages}</h1>
          <p className="lead">{t.languagesLead}</p>
          <p className="lead">{t.hebrewYes}</p>
          <input className="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search} />
          <div className="table-wrap card">
            <table>
              <thead>
                <tr><th>{t.colLang}</th><th>{t.colCode}</th><th>{t.colPack}</th><th>{t.colSize}</th><th>{t.colWer}</th><th></th></tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.codes + row.name}>
                    <td>{ui === "he" ? row.nameHe : row.name}</td>
                    <td>{row.codes}</td>
                    <td>{row.pack}</td>
                    <td>{row.size}</td>
                    <td>{row.fleurs}</td>
                    <td>{row.bundled ? t.hosted : t.engineOnly}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </main>
      )}

      {view === "about" && (
        <main className="section prose">
          <h1>{t.about}</h1>
          <p>{t.aboutBody}</p>
          <p>{t.privacy}</p>
          <p>{t.offline}</p>
          <p>{t.limit}</p>
          <h2>{t.bench}</h2>
          <p>{t.benchLead}</p>
          <h2>{t.faq}</h2>
          {[
            [t.faq1q, t.faq1a],
            [t.faq2q, t.faq2a],
            [t.faq3q, t.faq3a],
            [t.faq4q, t.faq4a],
            [t.faq5q, t.faq5a],
          ].map(([q, a]) => (
            <details key={q} className="card"><summary>{q}</summary><p>{a}</p></details>
          ))}
          <button type="button" className="secondary" onClick={() => { void clearModelCache().then(() => flash(t.cacheCleared)); }}>{t.clearCache}</button>
        </main>
      )}

      <nav className="bottom">
        <button type="button" className={view === "home" ? "on" : ""} onClick={() => setView("home")}>{t.navHome}</button>
        <button type="button" className={view === "langs" ? "on" : ""} onClick={() => setView("langs")}>{t.navLangs}</button>
        <button type="button" className={view === "about" ? "on" : ""} onClick={() => setView("about")}>{t.navAbout}</button>
      </nav>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
