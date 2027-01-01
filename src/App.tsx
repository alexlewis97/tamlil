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
  type SpeakerSegment,
  type Word,
} from "./captions";
import { downloadBlob, downloadText, wavBlob } from "./engine/audio";
import { diarize, disposeDiarization, pushLiveDiarization, startLiveDiarization, stopLiveDiarization } from "./engine/diarize";
import { decodeAudio, packFor, speechOnly, TinySession } from "./engine/session";
import { processTranscript, type TranscriptAction } from "./engine/openrouter";
import { Logo } from "./Logo";

const LANG_LABEL: Record<string, { he: string; en: string }> = {
  he: { he: "עברית", en: "Hebrew" },
  en: { he: "אנגלית", en: "English" },
  ru: { he: "רוסית", en: "Russian" },
  uk: { he: "אוקראינית", en: "Ukrainian" },
};

const SPEAKER_COLORS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)", "var(--s7)", "var(--s8)"];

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
  liveDiarInitMs?: number;
  liveDiarInferMs?: number;
  renderMs?: number;
  wallMs?: number;
};

function publishMetrics(patch: Metrics) {
  const w = window as Window & { __hakaldan?: Metrics; __tamlil?: Metrics };
  const next = { ...(w.__hakaldan || w.__tamlil || {}), ...patch };
  w.__hakaldan = next;
  w.__tamlil = next;
}

function savedLang(): UiLang {
  const v = localStorage.getItem("hakaldan.lang") || localStorage.getItem("tamlil.lang");
  return v === "en" ? "en" : "he";
}

function savedDiar(): boolean {
  const saved = localStorage.getItem("hakaldan.diar") ?? localStorage.getItem("tamlil.diar");
  return saved !== "0";
}

function formatRemain(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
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

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="9" y="3.5" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M6.5 11.5a5.5 5.5 0 0 0 11 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M12 17v3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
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
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [recChunks, setRecChunks] = useState<Float32Array[]>([]);
  const [names, setNames] = useState<Record<number, string>>({});
  const [about, setAbout] = useState(false);
  const [sheet, setSheet] = useState<"settings" | "export" | null>(null);
  const [toast, setToast] = useState("");
  const [diarError, setDiarError] = useState("");
  const [speakerCount, setSpeakerCount] = useState<number | null>(null);
  const [diarPending, setDiarPending] = useState(false);
  const [refining, setRefining] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [aiBusy, setAiBusy] = useState<TranscriptAction | null>(null);
  const [aiResult, setAiResult] = useState<{ action: TranscriptAction; text: string } | null>(null);
  const [aiError, setAiError] = useState("");
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const waveRef = useRef<HTMLCanvasElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const liveRef = useRef<{ stream: MediaStream; ctx: AudioContext; chunks: Float32Array[] } | null>(null);
  const sourceName = useRef("hakaldan");
  const liveOpen = useRef(false);
  const wordsRef = useRef<Word[]>([]);
  const lastPcm = useRef<Float32Array | null>(null);
  const resultRef = useRef<HTMLElement | null>(null);
  const liveEndRef = useRef<HTMLDivElement | null>(null);
  const jobStarted = useRef(0);
  const recStarted = useRef(0);
  const asrProgress = useRef(0);
  const diarProgress = useRef(0);
  const liveReady = useRef(false);
  const liveStarted = useRef(false);
  const liveGen = useRef(0);
  const liveQueue = useRef<Float32Array[]>([]);
  const liveSegments = useRef<SpeakerSegment[]>([]);

  useEffect(() => {
    document.documentElement.lang = ui;
    document.documentElement.dir = ui === "he" ? "rtl" : "ltr";
    localStorage.setItem("hakaldan.lang", ui);
    document.title = ui === "en" ? "HaKaldan" : "הקלדן";
  }, [ui]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("hakaldan.theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("hakaldan.diar", diarOn ? "1" : "0");
  }, [diarOn]);

  useEffect(() => {
    const release = () => {
      session.current.dispose();
      disposeDiarization();
    };
    window.addEventListener("pagehide", release);
    return () => window.removeEventListener("pagehide", release);
  }, []);

  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setElapsed((performance.now() - recStarted.current) / 1000), 250);
    return () => window.clearInterval(id);
  }, [recording]);

  useEffect(() => {
    if (!recording && !busy) return;
    liveEndRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [words, recording, busy]);

  useEffect(() => {
    if (!recording) return;
    let frame = 0;
    const draw = () => {
      const canvas = waveRef.current;
      const analyser = analyserRef.current;
      if (canvas && analyser) {
        const ctx = canvas.getContext("2d");
        const data = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(data);
        const dpr = window.devicePixelRatio || 1;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        if (canvas.width !== Math.floor(width * dpr)) {
          canvas.width = Math.floor(width * dpr);
          canvas.height = Math.floor(height * dpr);
        }
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, width, height);
          const bars = 28;
          const gap = 2;
          const barW = (width - gap * (bars - 1)) / bars;
          const ink = getComputedStyle(document.documentElement).getPropertyValue("--ink").trim() || "#141413";
          ctx.fillStyle = ink;
          for (let i = 0; i < bars; i++) {
            const sample = data[Math.floor((i / bars) * data.length)] || 128;
            const amp = Math.min(1, Math.max(0.18, (Math.abs(sample - 128) / 128) * 2.4));
            const h = Math.max(4, amp * height);
            const x = i * (barW + gap);
            const y = (height - h) / 2;
            ctx.globalAlpha = 0.4 + amp * 0.6;
            ctx.beginPath();
            ctx.roundRect(x, y, barW, h, 99);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [recording]);

  function noteProgress(next: number) {
    const clamped = Math.max(0, Math.min(0.99, next));
    setProgress(clamped);
    const elapsedJob = (performance.now() - jobStarted.current) / 1000;
    if (clamped > 0.04 && elapsedJob > 0.4) setEta(elapsedJob * (1 - clamped) / clamped);
    else setEta(null);
  }

  function combinedProgress() {
    if (!diarOn) return asrProgress.current;
    return asrProgress.current * 0.62 + diarProgress.current * 0.38;
  }

  function applySegments(segments: SpeakerSegment[]) {
    liveSegments.current = segments;
    const labeled = assignSpeakers(wordsRef.current, segments);
    wordsRef.current = labeled;
    setWords(labeled);
    const count = new Set(labeled.map((w) => w.speaker).filter((n): n is number => n !== undefined)).size;
    if (count) setSpeakerCount(count);
  }

  useEffect(() => {
    let cancelled = false;
    const s = session.current;
    const off = s.on((m) => {
      if (m.type === "transcript") {
        const incoming = m.words as Word[];
        setWords(liveSegments.current.length ? assignSpeakers(incoming, liveSegments.current) : incoming);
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
          if (liveSegments.current.length) next = assignSpeakers(next, liveSegments.current);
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
    // Boot once. Progress helpers close over the latest diarization flag through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stableWords = useMemo(() => words.filter((w) => !(w as Word & { partial?: boolean }).partial), [words]);
  const cues = useMemo(() => buildSubtitleCues(stableWords), [stableWords]);
  const speakers = useMemo(() => [...new Set(stableWords.map((w) => w.speaker).filter((n): n is number => n !== undefined))], [stableWords]);
  const turns = useMemo(() => speakerTurns(words), [words]);
  useEffect(() => {
    wordsRef.current = words;
  }, [words]);

  function flash(text: string) {
    setToast(text);
    setTimeout(() => setToast(""), 1600);
  }

  function speakerName(id: number) {
    return names[id] ?? `${t.speaker} ${id + 1}`;
  }

  function speakerColor(id: number) {
    return SPEAKER_COLORS[id % SPEAKER_COLORS.length];
  }

  async function runFile(file: File) {
    if (busy || recording) return;
    setBusy(true);
    setWords([]);
    setProgress(0);
    setEta(null);
    setNames({});
    setDiarError("");
    setSpeakerCount(null);
    setDiarPending(diarOn);
    setRefining(false);
    setAiResult(null);
    setAiError("");
    liveSegments.current = [];
    asrProgress.current = 0;
    diarProgress.current = 0;
    jobStarted.current = performance.now();
    sourceName.current = file.name.replace(/\.[^.]+$/, "") || "hakaldan";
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
      analyserRef.current = null;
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
      const hadLive = liveStarted.current;
      liveGen.current += 1;
      liveStarted.current = false;
      liveReady.current = false;
      liveQueue.current = [];
      setDiarPending(Boolean(diarOn && pcm));
      if (diarOn && pcm) setStatus(`${t.statusDiarize}…`);
      const liveStop = hadLive
        ? stopLiveDiarization().then((done) => {
          if (done.segments.length && !liveSegments.current.length) applySegments(done.segments);
          return done.inferMs;
        }).catch((err) => {
          setDiarError(`${t.diarizeError}: ${err instanceof Error ? err.message : String(err)}`);
          return 0;
        })
        : Promise.resolve(0);
      await stopped;
      liveOpen.current = false;
      if (diarOn && pcm) {
        setRefining(true);
        setStatus(t.refining);
        try {
          const separated = await diarize(pcm, (done) => {
            diarProgress.current = done;
            noteProgress(done);
          });
          const labeled = assignSpeakers(wordsRef.current.filter((w) => !(w as Word & { partial?: boolean }).partial), separated.segments);
          wordsRef.current = labeled;
          setWords(labeled);
          const count = new Set(labeled.map((w) => w.speaker).filter((n): n is number => n !== undefined)).size;
          setSpeakerCount(count || null);
          setDiarError("");
          setDiarPending(false);
          setRefining(false);
          publishMetrics({ liveDiarInferMs: await liveStop, diarInitMs: separated.initMs, diarInferMs: separated.inferMs });
          setStatus(t.statusDone);
          requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
        } catch (err) {
          setDiarError(`${t.diarizeError}: ${err instanceof Error ? err.message : String(err)}`);
          setDiarPending(false);
          setRefining(false);
          setStatus(t.diarizeError);
        }
      } else {
        await liveStop;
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
    setRefining(false);
    setAiResult(null);
    setAiError("");
    setElapsed(0);
    liveSegments.current = [];
    liveQueue.current = [];
    liveReady.current = false;
    liveStarted.current = diarOn;
    const generation = ++liveGen.current;
    try {
      const chosen = auto ? "he" : lang;
      const pack = packFor(chosen);
      if (!pack) throw new Error(t.packMissing);
      await session.current.loadPack(pack);
      const liveStart = diarOn
        ? startLiveDiarization((segments) => {
          if (liveGen.current === generation) applySegments(segments);
        }).then((info) => {
          if (liveGen.current !== generation) return;
          liveReady.current = true;
          publishMetrics({ liveDiarInitMs: info.initMs });
          const queued = liveQueue.current;
          liveQueue.current = [];
          for (const chunk of queued) pushLiveDiarization(chunk);
        }).catch((err) => {
          if (liveGen.current === generation) {
            liveStarted.current = false;
            setDiarError(`${t.diarizeError}: ${err instanceof Error ? err.message : String(err)}`);
          }
        })
        : Promise.resolve();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ctx = new AudioContext();
      const proc = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}this.t=t-n;this.p=c[n-1];this.q=x[n-1];if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}registerProcessor("p",P)`;
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([proc], { type: "text/javascript" })));
      const src = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, "p");
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyserRef.current = analyser;
      src.connect(analyser);
      src.connect(node);
      const chunks: Float32Array[] = [];
      liveRef.current = { stream, ctx, chunks };
      liveOpen.current = true;
      node.port.onmessage = (ev) => {
        const x = ev.data as Float32Array;
        chunks.push(x.slice());
        if (diarOn) {
          const copy = x.slice();
          if (liveReady.current) pushLiveDiarization(copy);
          else liveQueue.current.push(copy);
        }
        session.current.pushLive(x);
      };
      session.current.startLive(pack, chosen);
      if (ctx.state === "suspended") await ctx.resume();
      recStarted.current = performance.now();
      setRecording(true);
      setBusy(false);
      setStatus(t.record);
      void liveStart;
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

  function togglePlay() {
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  }

  function cycleRate() {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (mediaRef.current) mediaRef.current.playbackRate = next;
  }

  const exportNames = { ...names };
  for (const id of speakers) {
    if (!exportNames[id]) exportNames[id] = `${t.speaker} ${id + 1}`;
  }
  const plain = generatePlainText(stableWords, exportNames);
  async function runAi(action: TranscriptAction) {
    if (!plain.trim() || aiBusy) return;
    setAiBusy(action);
    setAiError("");
    try {
      const res = await processTranscript(plain, action, ui);
      setAiResult({ action, text: res.result });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : t.aiError);
    } finally {
      setAiBusy(null);
    }
  }
  const countLabel = refining
    ? t.refining
    : diarPending
      ? `${t.statusDiarize}…`
      : !speakerCount
        ? ""
        : speakerCount === 1
          ? t.speakerOne
          : `${t.speakersFound} ${speakerCount} ${t.speakersMany}`;
  const showSpeakerLine = refining || diarPending || (speakerCount !== null && speakerCount > 0);
  const showHero = !recording && !busy && words.length === 0 && !mediaUrl;
  const showProcessing = busy && !recording;
  const stage = (diarPending && progress >= 0.62 ? t.statusDiarize : status).replace(/…$/, "");
  const spoken = words.map((w) => w.text).join("");
  const hebrewChars = (spoken.match(/[\u0590-\u05FF]/g) || []).length;
  const latinChars = (spoken.match(/[A-Za-z]/g) || []).length;
  const transcriptDir = latinChars > hebrewChars ? "ltr" : hebrewChars > 0 ? "rtl" : lang === "he" ? "rtl" : "ltr";
  const logoLive = recording || busy || refining;

  return (
    <div
      className={`app${mediaUrl && !recording ? " has-player" : ""}${recording ? " is-recording" : ""}${dragging ? " drop-armed" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer.files[0];
        if (file) void runFile(file);
      }}
    >
      <header className="bar">
        <div className="brand-lockup">
          <Logo size={32} variant="mark" animated={logoLive} />
          <div>
            <div className="wordmark">{t.brand}</div>
            {ui === "en" && <div className="tagline">{t.tagline}</div>}
          </div>
        </div>
        <div className="bar-actions">
          {(words.length > 0 || mediaUrl) && !recording && (
            <button type="button" className="icon-btn" aria-label={t.export} onClick={() => setSheet("export")}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 4v11" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/><path d="M8 8l4-4 4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
            </button>
          )}
          <button type="button" className="icon-btn" onClick={() => setUi(ui === "he" ? "en" : "he")}>{ui === "he" ? "EN" : "עב"}</button>
          <button type="button" className="icon-btn" aria-label={t.settings} onClick={() => setSheet("settings")}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M5 8h14M5 16h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/><circle cx="9" cy="8" r="2" fill="var(--bg)" stroke="currentColor" strokeWidth="1.7"/><circle cx="15" cy="16" r="2" fill="var(--bg)" stroke="currentColor" strokeWidth="1.7"/></svg>
          </button>
        </div>
      </header>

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

      {showHero && (
        <section className="hero">
          <Logo size={88} animated title={t.brand} />
          <p className="hero-line drop-title" data-testid="hero-line">{t.hero}</p>
          <div className="mic-wrap">
            <span className="mic-ring" />
            <span className="mic-ring-2" />
            <button type="button" className="mic" data-testid="record" aria-label={t.record} disabled={busy} onClick={() => void toggleRecord()}>
              <MicIcon />
            </button>
          </div>
          <button type="button" className="upload" disabled={busy} onClick={() => fileRef.current?.click()}>
            {t.upload}
          </button>
          <p className="local">{t.local}</p>
        </section>
      )}

      {showProcessing && (
        <div className="job-strip">
          <div className="job-strip-top">
            <span>{stage}</span>
            <span>{Math.round(progress * 100)}%{eta !== null ? ` · ${formatRemain(eta)} ${t.remaining}` : ""}</span>
          </div>
          <div className="bar-track" data-testid="progress"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
        </div>
      )}

      <div className="status-sr" data-testid="status">{status}</div>
      {diarError && <p className="error" data-testid="diar-error" role="alert">{diarError}</p>}

      {(recording || showProcessing || words.length > 0 || refining) && (
        <section className="result" ref={resultRef}>
          {!recording && !showProcessing && (
            <div className="result-top">
              <div className="tabs">
                <button type="button" className={tab === "transcript" ? "on" : ""} onClick={() => setTab("transcript")}>{t.transcript}</button>
                <button type="button" className={tab === "subtitles" ? "on" : ""} onClick={() => setTab("subtitles")}>{t.subtitles}</button>
              </div>
              {showSpeakerLine && <p className="speaker-summary" data-testid="speaker-count">{countLabel}</p>}
            </div>
          )}
          {!recording && !showProcessing && stableWords.length > 0 && (
            <div className="ai-actions">
              <button type="button" className="ai-btn" data-testid="ai-summarize" disabled={Boolean(aiBusy)} onClick={() => void runAi("summarize")}>
                {aiBusy === "summarize" ? t.aiProcessing : t.summarize}
              </button>
              <button type="button" className="ai-btn" data-testid="ai-cleanup" disabled={Boolean(aiBusy)} onClick={() => void runAi("cleanup")}>
                {aiBusy === "cleanup" ? t.aiProcessing : t.cleanup}
              </button>
            </div>
          )}
          {aiError && <p className="error" data-testid="ai-error" role="alert">{aiError}</p>}
          {aiResult && (
            <div className="ai-card" data-testid="ai-result">
              <div className="ai-card-head">
                <strong>{aiResult.action === "cleanup" ? t.aiCleanup : t.aiSummary}</strong>
                <div className="ai-card-actions">
                  <button type="button" onClick={() => { void navigator.clipboard.writeText(aiResult.text); flash(t.copied); }}>{t.copy}</button>
                  <button type="button" onClick={() => setAiResult(null)}>{t.close}</button>
                </div>
              </div>
              <div className="ai-body" dir={transcriptDir}>{aiResult.text}</div>
            </div>
          )}
          {recording && showSpeakerLine && <p className="speaker-summary" data-testid="speaker-count">{countLabel}</p>}
          {speakers.length > 0 && (
            <div className="speakers">
              {speakers.map((id) => (
                <label key={id}>
                  <i className="avatar" style={{ background: speakerColor(id) }}>{(names[id] || String(id + 1)).slice(0, 1)}</i>
                  <input
                    aria-label={t.rename}
                    value={names[id] ?? `${t.speaker} ${id + 1}`}
                    onChange={(e) => setNames((prev) => ({ ...prev, [id]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
          )}
          {tab === "transcript" || recording || showProcessing ? (
            <div className="transcript" data-testid="transcript" dir={transcriptDir}>
              {words.length === 0 && <span className="empty">{recording ? t.listening : t.empty}</span>}
              {turns.map((turn, turnIndex) => {
                const start = turn.items.find((item) => item.word.text !== "\n" && item.word.text !== "\n\n")?.word.start || 0;
                const color = turn.speaker !== undefined ? speakerColor(turn.speaker) : undefined;
                const showAvatar = turn.speaker !== undefined || speakers.length > 0;
                return (
                  <div className={`turn${showAvatar ? "" : " plain"}`} key={turnIndex}>
                    {showAvatar && (
                      <i className="avatar" style={{ background: color || "var(--line-strong)", color: color ? "#fff" : "var(--muted)" }}>
                        {turn.speaker !== undefined ? (names[turn.speaker] || String(turn.speaker + 1)).slice(0, 1) : "·"}
                      </i>
                    )}
                    <div className="turn-body">
                      {turn.speaker !== undefined && (
                        <div className="turn-meta">
                          <button type="button" className="turn-label" data-testid="speaker-label" style={{ color }} onClick={() => seek(start)}>
                            {speakerName(turn.speaker)}
                          </button>
                          <span className="turn-time">{clock(start)}</span>
                        </div>
                      )}
                      <div className="turn-words">
                        {turn.items.map(({ word: w, index: i }) => w.text === "\n" || w.text === "\n\n" ? <br key={i} /> : (
                          <span key={i} className={(w as Word & { partial?: boolean }).partial ? "partial" : undefined}>
                            {i && !w.join ? " " : ""}
                            <button
                              type="button"
                              className={`word${now >= w.start && now < (w.end || w.start + 0.4) ? " now" : ""}`}
                              style={w.speaker !== undefined ? { color: speakerColor(w.speaker) } : undefined}
                              data-start={w.start}
                              onClick={() => seek(w.start)}
                            >
                              {w.text}
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={liveEndRef} />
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
        </section>
      )}

      {recording && (
        <div className="rec-bar">
          <div className="rec-bar-inner">
            <canvas ref={waveRef} className="wave" aria-label={t.level} />
            <div className="timer">{clock(elapsed)}</div>
            <button type="button" className="stop" data-testid="record" aria-label={t.stop} onClick={() => void toggleRecord()}><i /></button>
          </div>
        </div>
      )}

      {mediaUrl && !recording && (
        <div className="player">
          <div className="player-inner">
            <video
              ref={mediaRef}
              data-testid="player"
              src={mediaUrl}
              playsInline
              className={mediaKind === "video" ? "video" : "audio"}
              onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
            />
            <button type="button" className="play" aria-label={playing ? t.pause : t.play} onClick={togglePlay}>
              {playing ? "❚❚" : "▶"}
            </button>
            <div className="scrub" dir="ltr">
              <input
                type="range"
                min={0}
                max={duration || 0}
                step={0.05}
                value={Math.min(now, duration || 0)}
                aria-label={t.play}
                onChange={(e) => {
                  const time = Number(e.target.value);
                  if (mediaRef.current) mediaRef.current.currentTime = time;
                  setNow(time);
                }}
              />
              <div className="times"><span>{clock(now)}</span><span>{clock(duration)}</span></div>
            </div>
            <button type="button" className="speed" aria-label={t.speed} onClick={cycleRate}>{rate}×</button>
          </div>
        </div>
      )}

      {!recording && (
        <footer className="foot">
          <button type="button" className="link" onClick={() => setAbout(true)}>{t.about}</button>
        </footer>
      )}

      <div className="sheet-back" hidden={sheet !== "settings"} onClick={() => setSheet(null)}>
        <div className="sheet" role="dialog" aria-label={t.settings} onClick={(e) => e.stopPropagation()}>
          <div className="sheet-handle" />
          <h2>{t.settings}</h2>
          <label className="sheet-row">
            <span>{t.auto}</span>
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
          </label>
          <label className="sheet-row">
            <span>{t.language}</span>
            <select aria-label={t.language} value={lang} disabled={auto} onChange={(e) => setLang(e.target.value)}>
              <option value="he">{t.hebrew}</option>
              <option value="en">{t.english}</option>
              <option value="ru">{t.russian}</option>
              <option value="uk">{t.ukrainian}</option>
            </select>
          </label>
          <label className="sheet-row">
            <span>{t.diarize}</span>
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
                  setRefining(false);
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
          </label>
          <label className="sheet-row">
            <span>{theme === "dark" ? t.themeDark : t.themeLight}</span>
            <button type="button" className="sheet-action" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? t.themeLight : t.themeDark}</button>
          </label>
        </div>
      </div>

      <div className="sheet-back" hidden={sheet !== "export"} onClick={() => setSheet(null)}>
        <div className="sheet" role="dialog" aria-label={t.export} onClick={(e) => e.stopPropagation()}>
          <div className="sheet-handle" />
          <h2>{t.export}</h2>
          <div className="exports">
            <button type="button" disabled={!stableWords.length} onClick={() => downloadText(generateSRT(cues, exportNames), `${sourceName.current}.srt`, "application/x-subrip")}>{t.srt}</button>
            <button type="button" disabled={!stableWords.length} onClick={() => downloadText(generateVTT(cues, exportNames), `${sourceName.current}.vtt`, "text/vtt")}>{t.vtt}</button>
            <button type="button" disabled={!stableWords.length} onClick={() => downloadText(generateMarkdown(cues, exportNames), `${sourceName.current}.md`, "text/markdown")}>{t.markdown}</button>
            <button type="button" data-testid="txt" disabled={!stableWords.length} onClick={() => downloadText(plain, `${sourceName.current}.txt`, "text/plain")}>{t.text}</button>
            <button type="button" data-testid="copy" disabled={!stableWords.length} onClick={() => { void navigator.clipboard.writeText(plain); flash(t.copied); }}>{t.copy}</button>
            <button type="button" disabled={!recChunks.length} onClick={() => downloadBlob(wavBlob(recChunks), "recording-16k.wav")}>{t.wav}</button>
            <button type="button" onClick={() => { setWords([]); setSpeakerCount(null); setDiarError(""); setAiResult(null); setAiError(""); setMediaUrl(null); setStatus(t.statusReady); setSheet(null); }}>{t.clear}</button>
          </div>
        </div>
      </div>

      {about && (
        <div className="sheet-back" role="dialog" aria-modal="true" aria-label={t.about} onClick={() => setAbout(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <h2>{t.about}</h2>
            <p>{t.aboutBody}</p>
            <p><a href="/licenses/Apache-2.0.txt">{t.licenseTiny}</a> · <a href="/licenses/MIT-silero-vad.txt">{t.licenseVad}</a></p>
            <p><a href="/licenses/OpenMDW-1.1.txt">{t.licenseDiar}</a> · <a href="/licenses/MIT-nemotron-diarization-web.txt">MIT</a> · <a href="/licenses/MIT-onnxruntime.txt">{t.licenseRuntime}</a></p>
            <button type="button" className="mic" style={{ width: "auto", height: 44, borderRadius: 999, padding: "0 18px", marginTop: 8 }} onClick={() => setAbout(false)}>{t.close}</button>
          </div>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
