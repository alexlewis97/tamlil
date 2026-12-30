export interface Word {
  text: string;
  start: number;
  end: number;
  join?: boolean;
  speaker?: number;
}

export interface Cue {
  start: number;
  end: number;
  text: string;
  plain: string;
  speaker?: number;
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;
const LEADING_PUNCT_RE = /^[.,!?;:。？！、，؛؟۔।]/;

export function wordsToPlainText(words: Word[]): string {
  return words
    .filter((w) => w.text !== "\n" && w.text !== "\n\n")
    .map((w, i) => (i && !w.join ? " " : "") + w.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function isMostlyCJK(text: string): boolean {
  const cjk = (text.match(CJK_RE) || []).length;
  return cjk > 0 && cjk / Math.max(1, text.length) >= 0.25;
}

export function wrapSubtitleLines(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  const words = clean.split(" ");
  if (words.length < 2) return clean;
  const mid = clean.length / 2;
  let bestIdx = 1;
  let bestDiff = Infinity;
  let acc = 0;
  for (let i = 0; i < words.length - 1; i++) {
    acc += words[i].length + (i > 0 ? 1 : 0);
    const diff = Math.abs(acc - mid);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i + 1;
    }
  }
  const first = words.slice(0, bestIdx).join(" ");
  const second = words.slice(bestIdx).join(" ");
  if (first.length <= maxChars && second.length <= maxChars) return first + "\n" + second;
  return first + "\n" + second;
}

export function buildSubtitleCues(words: Word[]): Cue[] {
  const cues: Cue[] = [];
  const sentenceEnd = /[.?!。？！।۔]$/;
  let buf: Word[] = [];

  const flush = (nextStart?: number) => {
    if (!buf.length) return;
    const plain = wordsToPlainText(buf);
    if (plain) {
      const start = Number(buf[0].start) || 0;
      const last = buf[buf.length - 1];
      let end = typeof last.end === "number" && last.end > last.start
        ? last.end
        : Math.max(start + 0.9, (Number(last.start) || start) + 0.48);
      if (typeof nextStart === "number" && nextStart > start + 0.15) {
        end = Math.min(end, Math.max(start + 0.35, nextStart - 0.04));
      }
      const cjk = isMostlyCJK(plain);
      const speaker = majoritySpeaker(buf);
      cues.push({
        start,
        end,
        plain,
        text: wrapSubtitleLines(plain, cjk ? 20 : 42),
        speaker,
      });
    }
    buf = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.text === "\n" || w.text === "\n\n") {
      flush(words[i + 1]?.start);
      continue;
    }
    if (buf.length && !LEADING_PUNCT_RE.test(w.text)) {
      const prev = buf[buf.length - 1];
      const gap = (Number(w.start) || 0) - (Number(prev.end || prev.start) || 0);
      const curText = wordsToPlainText(buf);
      const dur = (Number(w.start) || 0) - (Number(buf[0].start) || 0);
      const cjk = isMostlyCJK(curText);
      const charLimit = cjk ? 24 : 74;
      const speakerChanged = w.speaker !== undefined && prev.speaker !== undefined && w.speaker !== prev.speaker;
      if (gap > 0.75 || dur > 5.0 || curText.length >= charLimit || speakerChanged) flush(Number(w.start));
    }
    buf.push(w);
    const curLen = wordsToPlainText(buf).length;
    const cjkNow = isMostlyCJK(wordsToPlainText(buf));
    if (sentenceEnd.test(w.text) && curLen >= (cjkNow ? 8 : 16)) flush(words[i + 1]?.start);
  }
  flush();
  return cues;
}

function formatTime(sec: number, comma: string): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const milli = ms % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}${comma}${pad(milli, 3)}`;
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function cueBody(cue: Cue, names: Record<number, string>, vtt: boolean): string {
  if (cue.speaker === undefined) return cue.text;
  const name = names[cue.speaker] || `Speaker ${cue.speaker + 1}`;
  return vtt ? `<v ${name}>${cue.text}` : `${name}: ${cue.text}`;
}

export function generateSRT(cues: Cue[], names: Record<number, string> = {}): string {
  return cues.map((c, i) => `${i + 1}\n${formatTime(c.start, ",")} --> ${formatTime(c.end, ",")}\n${cueBody(c, names, false)}`).join("\n\n") + "\n";
}

export function generateVTT(cues: Cue[], names: Record<number, string> = {}): string {
  return "WEBVTT\n\n" + cues.map((c) => `${formatTime(c.start, ".")} --> ${formatTime(c.end, ".")}\n${cueBody(c, names, true)}`).join("\n\n") + "\n";
}

export function generateMarkdown(cues: Cue[], names: Record<number, string> = {}): string {
  return cues.map((c) => {
    const who = c.speaker === undefined ? "" : `${names[c.speaker] || `Speaker ${c.speaker + 1}`}: `;
    return `- **[${formatClock(c.start)}]** ${who}${c.plain}`;
  }).join("\n") + "\n";
}

export function generatePlainText(words: Word[], names: Record<number, string> = {}): string {
  if (!words.some((w) => w.speaker !== undefined)) return wordsToPlainText(words);
  const lines: string[] = [];
  let current: number | undefined;
  let buf: Word[] = [];
  const flush = () => {
    if (!buf.length) return;
    const name = current === undefined ? "" : `${names[current] || `Speaker ${current + 1}`}: `;
    lines.push(name + wordsToPlainText(buf));
    buf = [];
  };
  for (const w of words) {
    if (w.text === "\n" || w.text === "\n\n") continue;
    if (buf.length && w.speaker !== current) flush();
    current = w.speaker;
    buf.push(w);
  }
  flush();
  return lines.join("\n\n");
}

export interface SpeakerSegment {
  speaker: number;
  start: number;
  end: number;
}

function majoritySpeaker(words: Word[]): number | undefined {
  const counts = new Map<number, number>();
  for (const w of words) {
    if (w.speaker === undefined) continue;
    counts.set(w.speaker, (counts.get(w.speaker) || 0) + 1);
  }
  let best: number | undefined;
  let n = 0;
  for (const [speaker, count] of counts) {
    if (count > n) {
      best = speaker;
      n = count;
    }
  }
  return best;
}

function segmentDistance(word: Word, seg: SpeakerSegment): number {
  const start = word.start || 0;
  const end = word.end || start;
  if (end < seg.start) return seg.start - end;
  if (start > seg.end) return start - seg.end;
  return 0;
}

export function speakerTurns(words: Word[]): { speaker?: number; items: { word: Word; index: number }[] }[] {
  const turns: { speaker?: number; items: { word: Word; index: number }[] }[] = [];
  words.forEach((word, index) => {
    const last = turns[turns.length - 1];
    if (!last || (word.speaker !== undefined && last.speaker !== undefined && word.speaker !== last.speaker)) {
      turns.push({ speaker: word.speaker, items: [{ word, index }] });
      return;
    }
    if (last.speaker === undefined && word.speaker !== undefined) last.speaker = word.speaker;
    last.items.push({ word, index });
  });
  return turns;
}

export function assignSpeakers(words: Word[], segments: SpeakerSegment[]): Word[] {
  const labeled = words.map((w) => {
    if (w.text === "\n" || w.text === "\n\n") return w;
    const mid = ((w.start || 0) + (w.end || w.start || 0)) / 2;
    let best: SpeakerSegment | null = null;
    let bestOverlap = 0;
    for (const seg of segments) {
      const overlap = Math.min(w.end || mid, seg.end) - Math.max(w.start || mid, seg.start);
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        best = seg;
      } else if (!best && mid >= seg.start && mid <= seg.end) {
        best = seg;
      }
    }
    if (!best) {
      let nearest: SpeakerSegment | null = null;
      let nearestDist = 0.5;
      for (const seg of segments) {
        const dist = segmentDistance(w, seg);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = seg;
        }
      }
      best = nearest;
    }
    return best ? { ...w, speaker: best.speaker } : w;
  });
  const order = new Map<number, number>();
  return labeled.map((w) => {
    if (w.speaker === undefined) return w;
    if (!order.has(w.speaker)) order.set(w.speaker, order.size);
    return { ...w, speaker: order.get(w.speaker) };
  });
}
