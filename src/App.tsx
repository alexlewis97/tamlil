import { useEffect, useMemo, useRef, useState } from "react";
import { STRINGS, type UiLang } from "./i18n";
import {
  assignSpeakers,
  buildSubtitleCues,
  generateMarkdown,
  generatePlainText,
  generateSRT,
  generateVTT,
  speakerTurns,
  type Word,
} from "./captions";
import { downloadBlob, downloadText, wavBlob } from "./engine/audio";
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
  decodeMs?: number;
  resampleMs?: number;
  detectMs?: number;
  packMs?: number;
  inferMs?: number;
  audioSec?: number;
  rtf?: number;
  workers?: number;
  diarInitMs?: number;
  diarInferMs?: number;
  renderMs?: number;
  wallMs?: number;
};

function publishMetrics(patch: Metrics) {
  const w = window as Window & { __tamlil?: Metrics };
  w.__tamlil = { ...(w.__tamlil || {}), ...patch };
}

function savedLang(): UiLang {
  const v = localStorage.getItem("tamlil.lang");
  return v === "en" ? "en" : "he";
}

function savedDiar(): boolean {
  return localStorage.getItem("tamlil.diar") !== "0";
}

function formatRemain(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function concatPcm(chunks: Float32Array[]): Float32Array {
  const pcm = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    pcm.set(chunk, offset);
    offset += chunk.length;
  }
  return pcm;
}

export default function App() {
  const [ui, setUi] = useState<UiLang>(savedLang);
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "light");
  const t = STRINGS[ui];
  const session = useRef(new TinySession());
  const [status, setStatus] = useState(t.statusBoot);
  const [progress, setProgress] = useState(0);
  const [eta, setEta] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [auto, setAuto] = useState(true);
  const [lang, setLang] = useState("he");
  const [diarOn, setDiarOn] = useState(savedDiar);
  const [words, setWords] = useState<Word[]>([]);
  const [tab, setTab] = useState<"transcript" | "subtitles">("transcript");
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaKind, setMediaKind] = useState<"audio" | "video">("audio");
  const [now, setNow] = useState(0);
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [recChunks, setRecChunks] = useState<Float32Array[]>([]);
  const [names, setNames] = useState<Record<number, string>>({});
  const [about, setAbout] = useState(false);
  const [toast, setToast] = useState("");
  const [diarError, setDiarError] = useState("");
  const [speakerCount, setSpeakerCount] = useState<number | null>(null);
  const [diarPending, setDiarPending] = useState(false);
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const liveRef = useRef<{ stream: MediaStream; ctx: AudioContext; chunks: Float32Array[] } | null>(null);
  const sourceName = useRef("tamlil");
  const liveOpen = useRef(false);
  const wordsRef = useRef<Word[]>([]);
  const lastPcm = useRef<Float32Array | null>(null);
  const resultRef = useRef<HTMLElement | null>(null);
  const jobStarted = useRef(0);
  const asrProgress = useRef(0);
  const diarProgress = useRef(0);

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
    localStorage.setItem("tamlil.diar", diarOn ? "1" : "0");
  }, [diarOn]);

  function noteProgress(next: number) {
    const clamped = Math.max(0, Math.min(0.99, next));
    setProgress(clamped);
    const elapsed = (performance.now() - jobStarted.current) / 1000;
    if (clamped > 0.04 && elapsed > 0.4) setEta(elapsed * (1 - clamped) / clamped);
    else setEta(null);
  }

  function combinedProgress() {
    if (!diarOn) return asrProgress.current;
    return asrProgress.current * 0.62 + diarProgress.current * 0.38;
  }

  useEffect(() => {
    let cancelled = false;
    const s = session.current;
    const off = s.on((m) => {
      if (m.type === "transcript") {
        setWords(m.words as Word[]);
      }
      if (m.type === "events" && liveOpen.current) {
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
      if (m.type === "ui-progress") {
        asrProgress.current = Number(m.done) || 0;
        noteProgress(combinedProgress());
      }
    });
    const bootStarted = performance.now();
    s.boot()
      .then(() => {
        if (cancelled) return;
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

  const stableWords = useMemo(() => words.filter((w) => !(w as Word & { partial?: boolean }).partial), [words]);
  const cues = useMemo(() => buildSubtitleCues(stableWords), [stableWords]);
  const speakers = useMemo(() => [...new Set(stableWords.map((w) => w.speaker).filter((n): n is number => n !== undefined))], [stableWords]);
  const turns = useMemo(() => speakerTurns(words), [words]);
  wordsRef.current = words;

  function flash(text: string) {
    setToast(text);
    setTimeout(() => setToast(""), 1600);
  }

  function speakerName(id: number) {
    return names[id] ?? `${t.speaker} ${id + 1}`;
  }

  async function runFile(file: File) {
    if (busy) return;
    setBusy(true);
    setWords([]);
    setProgress(0);
    setEta(null);
    setNames({});
    setDiarError("");
    setSpeakerCount(null);
    setDiarPending(diarOn);
    asrProgress.current = 0;
    diarProgress.current = 0;
    jobStarted.current = performance.now();
    sourceName.current = file.name.replace(/\.[^.]+$/, "") || "tamlil";
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    const url = URL.createObjectURL(file);
    setMediaUrl(url);
    setMediaKind(file.type.startsWith("video") ? "video" : "audio");
    const wall0 = performance.now();
    try {
      setStatus(t.statusDecode);
      const decoded = await decodeAudio(await file.arrayBuffer());
      const pcm = decoded.pcm;
      let chosen = lang;
      let detectMs = 0;
      if (auto) {
        setStatus(t.statusDetect);
        const detect0 = performance.now();
        const speech = speechOnly(pcm);
        const clip = speech.length > 16000 * 20 ? speech.slice(0, 16000 * 20) : speech;
        const verdict = clip.length > 8000 ? await session.current.detect(clip) : null;
        detectMs = performance.now() - detect0;
        if (verdict && verdict.p >= 0.4) chosen = verdict.lang;
        else chosen = "he";
        setLang(chosen);
      }
      const pack = packFor(chosen);
      if (!pack) {
        setDiarPending(false);
        setStatus(t.packMissing);
        setBusy(false);
        return;
      }
      const overlapDiar = diarOn && (navigator.hardwareConcurrency || 2) >= 3;
      const startDiar = () => diarize(pcm, (done) => {
        diarProgress.current = done;
        noteProgress(combinedProgress());
      }).then((d) => ({ ok: true as const, d })).catch((err) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));
      let diarTask = overlapDiar ? startDiar() : null;
      setStatus(`${t.statusLoad}…`);
      const packStarted = performance.now();
      await session.current.loadPack(pack, (got, total) => noteProgress(total ? got / total : 0));
      const packMs = performance.now() - packStarted;
      lastPcm.current = pcm;
      asrProgress.current = 0;
      setStatus(overlapDiar ? `${t.statusTranscribe} · ${t.statusDiarize}…` : `${t.statusTranscribe}…`);
      noteProgress(combinedProgress());
      const result = await session.current.transcribeFile(pack, chosen, pcm.slice());
      asrProgress.current = 1;
      noteProgress(combinedProgress());
      let next = result.words;
      let diarInitMs = 0;
      let diarInferMs = 0;
      if (diarOn && !diarTask) diarTask = startDiar();
      if (diarTask) {
        setStatus(`${t.statusDiarize}…`);
        const separated = await diarTask;
        if (separated.ok) {
          diarInitMs = separated.d.initMs;
          diarInferMs = separated.d.inferMs;
          next = assignSpeakers(result.words, separated.d.segments);
          setSpeakerCount(new Set(next.map((w) => w.speaker).filter((n): n is number => n !== undefined)).size);
          setDiarError("");
        } else {
          setDiarError(`${t.diarizeError}: ${separated.error}`);
          setSpeakerCount(null);
        }
        setDiarPending(false);
      } else {
        setDiarPending(false);
      }
      const render0 = performance.now();
      setWords(next);
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      resultRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      publishMetrics({
        mode: session.current.mode,
        decodeMs: decoded.decodeMs,
        resampleMs: decoded.resampleMs,
        detectMs,
        packMs,
        inferMs: result.inferMs,
        audioSec: pcm.length / 16000,
        rtf: result.rtf,
        workers: result.workers,
        diarInitMs,
        diarInferMs,
        renderMs: performance.now() - render0,
        wallMs: performance.now() - wall0,
      });
      const speed = result.rtf > 0 ? (1 / result.rtf).toFixed(1) : "—";
      setStatus(next.length ? `${t.statusDone} · ${speed}× · ${LANG_LABEL[result.lang]?.[ui] || result.lang}` : t.noSpeech);
    } catch (err) {
      setDiarPending(false);
      setStatus(err instanceof Error ? err.message : t.decodeError);
    } finally {
      setBusy(false);
      setProgress(0);
      setEta(null);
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
      const chunks = live?.chunks || [];
      setRecChunks(chunks);
      setBusy(true);
      jobStarted.current = performance.now();
      asrProgress.current = 1;
      diarProgress.current = 0;
      const stopped = session.current.stopLive();
      if (chunks.length) {
        const blob = wavBlob(chunks);
        if (mediaUrl) URL.revokeObjectURL(mediaUrl);
        setMediaUrl(URL.createObjectURL(blob));
        setMediaKind("audio");
      }
      const pcm = chunks.length ? concatPcm(chunks) : null;
      lastPcm.current = pcm;
      setDiarPending(Boolean(diarOn && pcm));
      if (diarOn && pcm) setStatus(`${t.statusDiarize}…`);
      const diarTask = diarOn && pcm
        ? diarize(pcm, (done) => {
          diarProgress.current = done;
          noteProgress(done);
        }).then((d) => ({ ok: true as const, d })).catch((err) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }))
        : null;
      await stopped;
      liveOpen.current = false;
      if (diarTask) {
        setStatus(`${t.statusDiarize}…`);
        const separated = await diarTask;
        if (separated.ok) {
          const labeled = assignSpeakers(wordsRef.current.filter((w) => !(w as Word & { partial?: boolean }).partial), separated.d.segments);
          setWords(labeled);
          setSpeakerCount(new Set(labeled.map((w) => w.speaker).filter((n): n is number => n !== undefined)).size);
          setDiarError("");
          setDiarPending(false);
          setStatus(t.statusDone);
          requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
        } else {
          setDiarError(`${t.diarizeError}: ${separated.error}`);
          setDiarPending(false);
          setStatus(t.diarizeError);
        }
      } else {
        setDiarPending(false);
        setStatus(t.statusDone);
      }
      setBusy(false);
      setProgress(0);
      setEta(null);
      return;
    }
    setBusy(true);
    setWords([]);
    setRecChunks([]);
    setDiarError("");
    setSpeakerCount(null);
    setDiarPending(false);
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
      liveOpen.current = true;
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
      liveOpen.current = false;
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

  const exportNames = { ...names };
  for (const id of speakers) {
    if (!exportNames[id]) exportNames[id] = `${t.speaker} ${id + 1}`;
  }
  const plain = generatePlainText(stableWords, exportNames);
  const countLabel = diarPending
    ? `${t.statusDiarize}…`
    : speakerCount === null
      ? ""
      : speakerCount === 1
        ? t.speakerOne
        : `${t.speakersFound} ${speakerCount} ${t.speakersMany}`;
  const showSpeakerLine = diarPending || speakerCount !== null;

  return (
    <div className="app">
      <header className="top">
        <strong className="brand">{t.brand}</strong>
        <div className="top-actions">
          <button type="button" className="ghost" onClick={() => setUi(ui === "he" ? "en" : "he")}>{ui === "he" ? "EN" : "עב"}</button>
          <button type="button" className="ghost" aria-label={theme === "dark" ? "light" : "dark"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? "☀" : "☾"}</button>
        </div>
      </header>

      <main>
        <section
          className="drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files[0];
            if (file) void runFile(file);
          }}
        >
          <button type="button" className="drop-hit" disabled={busy && !recording} onClick={() => fileRef.current?.click()}>
            <span className="drop-title">{t.drop}</span>
            <span className="drop-hint">{t.dropHint}</span>
          </button>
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
              <select aria-label={t.language} value={lang} disabled={auto} onChange={(e) => setLang(e.target.value)}>
                <option value="he">{t.hebrew}</option>
                <option value="en">{t.english}</option>
                <option value="ru">{t.russian}</option>
                <option value="uk">{t.ukrainian}</option>
              </select>
            </label>
            <label className="check">
              <input
                data-testid="diarize"
                type="checkbox"
                checked={diarOn}
                onChange={(e) => {
                  const on = e.target.checked;
                  setDiarOn(on);
                  if (!on) {
                    setSpeakerCount(null);
                    setDiarPending(false);
                    setDiarError("");
                    setWords((prev) => prev.map((word) => ({ ...word, speaker: undefined })));
                    return;
                  }
                  const pcm = lastPcm.current;
                  if (!pcm || !wordsRef.current.length || recording) return;
                  setBusy(true);
                  setDiarPending(true);
                  setSpeakerCount(null);
                  setStatus(`${t.statusDiarize}…`);
                  void diarize(pcm, (done) => setProgress(Math.min(0.99, done)))
                    .then((d) => {
                      const labeled = assignSpeakers(wordsRef.current.filter((w) => !(w as Word & { partial?: boolean }).partial), d.segments);
                      setWords(labeled);
                      setSpeakerCount(new Set(labeled.map((w) => w.speaker).filter((n): n is number => n !== undefined)).size);
                      setDiarPending(false);
                      setDiarError("");
                      setStatus(t.statusDone);
                      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
                    })
                    .catch((err) => {
                      const message = err instanceof Error ? err.message : String(err);
                      setDiarPending(false);
                      setDiarError(`${t.diarizeError}: ${message}`);
                      setStatus(t.diarizeError);
                    })
                    .finally(() => {
                      setBusy(false);
                      setProgress(0);
                    });
                }}
              />
              {t.diarize}
            </label>
          </div>
          <div className="status" data-testid="status">{status}</div>
          {showSpeakerLine && <div className="speaker-summary" data-testid="speaker-count">{countLabel}</div>}
          {(busy || progress > 0) && (
            <div className="progress-wrap">
              <div className="bar" data-testid="progress"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
              <div className="progress-meta">
                <span>{Math.round(progress * 100)}%</span>
                {eta !== null && <span>{formatRemain(eta)} {t.remaining}</span>}
              </div>
            </div>
          )}
          {diarError && <p className="error" data-testid="diar-error" role="alert">{diarError}</p>}
        </section>

        {mediaUrl && (
          <section className="player">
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

        <section className="result" ref={resultRef}>
          <div className="tabs">
            <button type="button" className={tab === "transcript" ? "on" : ""} onClick={() => setTab("transcript")}>{t.transcript}</button>
            <button type="button" className={tab === "subtitles" ? "on" : ""} onClick={() => setTab("subtitles")}>{t.subtitles}</button>
          </div>
          {showSpeakerLine && <div className="speaker-summary" data-testid="speaker-count-result">{countLabel}</div>}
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
            <div className="transcript" data-testid="transcript" dir={lang === "he" ? "rtl" : "ltr"}>
              {words.length === 0 && <span className="empty">{t.empty}</span>}
              {turns.map((turn, turnIndex) => (
                <div className="turn" key={turnIndex} style={turn.speaker !== undefined ? { color: SPEAKER_COLORS[turn.speaker % SPEAKER_COLORS.length] } : undefined}>
                  {turn.speaker !== undefined && (
                    <div className="turn-label" data-testid="speaker-label" style={{ color: SPEAKER_COLORS[turn.speaker % SPEAKER_COLORS.length] }}>
                      {speakerName(turn.speaker)}
                    </div>
                  )}
                  <div className="turn-words">
                    {turn.items.map(({ word: w, index: i }) => w.text === "\n" || w.text === "\n\n" ? <br key={i} /> : (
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
                </div>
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
          <div className="exports">
            <button type="button" disabled={!stableWords.length} onClick={() => downloadText(generateSRT(cues, exportNames), `${sourceName.current}.srt`, "application/x-subrip")}>{t.srt}</button>
            <button type="button" disabled={!stableWords.length} onClick={() => downloadText(generateVTT(cues, exportNames), `${sourceName.current}.vtt`, "text/vtt")}>{t.vtt}</button>
            <button type="button" disabled={!stableWords.length} onClick={() => downloadText(generateMarkdown(cues, exportNames), `${sourceName.current}.md`, "text/markdown")}>{t.markdown}</button>
            <button type="button" data-testid="txt" disabled={!stableWords.length} onClick={() => downloadText(plain, `${sourceName.current}.txt`, "text/plain")}>{t.text}</button>
            <button type="button" data-testid="copy" disabled={!stableWords.length} onClick={() => { void navigator.clipboard.writeText(plain); flash(t.copied); }}>{t.copy}</button>
            <button type="button" disabled={!recChunks.length} onClick={() => downloadBlob(wavBlob(recChunks), "recording-16k.wav")}>{t.wav}</button>
            <button type="button" onClick={() => { setWords([]); setSpeakerCount(null); setDiarError(""); setStatus(t.statusReady); }}>{t.clear}</button>
          </div>
          <p className="meta">{stableWords.filter((w) => w.text !== "\n" && w.text !== "\n\n").length} {t.words} · {cues.length} {t.cues}</p>
        </section>
      </main>

      <footer className="foot">
        <button type="button" className="link" onClick={() => setAbout(true)}>{t.about}</button>
      </footer>

      {about && (
        <div className="modal" role="dialog" aria-modal="true" aria-label={t.about}>
          <div className="modal-card">
            <h2>{t.about}</h2>
            <p>{t.aboutBody}</p>
            <p><a href="/licenses/Apache-2.0.txt">{t.licenseTiny}</a></p>
            <p><a href="/licenses/OpenMDW-1.1.txt">{t.licenseDiar}</a> · <a href="/licenses/MIT-nemotron-diarization-web.txt">MIT</a></p>
            <button type="button" className="primary" onClick={() => setAbout(false)}>{t.close}</button>
          </div>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

