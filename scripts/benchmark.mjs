import puppeteer from "puppeteer-core";
import { writeFileSync } from "node:fs";

const base = process.env.BASE || "http://127.0.0.1:4173";
const clips = [
  { id: "he-1m", file: "/tmp/samples/he-1m.wav", lang: "he", seconds: 60 },
  { id: "he-5m", file: "/tmp/samples/he-5m.wav", lang: "he", seconds: 300 },
  { id: "en-1m", file: "/tmp/samples/en-1m.wav", lang: "en", seconds: 60 },
  { id: "en-5m", file: "/tmp/samples/en-5m.wav", lang: "en", seconds: 300 },
];

async function open(wasm) {
  const browser = await puppeteer.launch({
    executablePath: "/usr/local/bin/google-chrome",
    headless: "new",
    args: ["--no-sandbox", "--disable-gpu"],
  });
  const page = await browser.newPage();
  page.on("pageerror", (err) => console.error("PAGEERROR", err.message));
  const url = wasm ? `${base}/?wasm=${wasm}` : base;
  const t0 = Date.now();
  await page.goto(url, { waitUntil: "networkidle0", timeout: 120000 });
  await page.waitForFunction(() => /מוכן|Ready/.test(document.querySelector("[data-testid=status]")?.textContent || ""), { timeout: 120000 });
  const firstLoadMs = Date.now() - t0;
  const metrics = await page.evaluate(() => window.__hakaldan || {});
  return { browser, page, firstLoadMs, metrics };
}

async function runClip(page, clip, diarize) {
  await page.evaluate((lang, diarize) => {
    const boxes = [...document.querySelectorAll("input[type=checkbox]")];
    if (boxes[0]?.checked) boxes[0].click();
    const diar = document.querySelector("[data-testid=diarize]");
    if (diar && diar.checked !== diarize) diar.click();
    const sel = document.querySelector("select");
    sel.value = lang;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    window.__hakaldan = {};
  }, clip.lang, diarize);
  const input = await page.$("[data-testid=file]");
  const t0 = Date.now();
  await input.uploadFile(clip.file);
  await page.waitForFunction(() => {
    const text = document.querySelector("[data-testid=status]")?.textContent || "";
    return /הסתיים|Done|לא זוהה|No speech|Error|שגיאה|נכשל|missing|failed/i.test(text);
  }, { timeout: 600000 });
  const wallMs = Date.now() - t0;
  const status = await page.$eval("[data-testid=status]", (el) => el.textContent);
  const metrics = await page.evaluate(() => window.__hakaldan || {});
  const words = await page.$eval("[data-testid=transcript]", (el) => el.textContent || "");
  if (!/הסתיים|Done/.test(status || "") || words.length < 20) {
    throw new Error(`${clip.id} failed: ${status} :: ${words.slice(0, 120)}`);
  }
  return { wallMs, status, metrics, chars: words.length };
}

const report = { chrome: "", asr: [], diar: [] };

{
  const { browser, page, firstLoadMs, metrics } = await open("relaxed");
  report.chrome = await browser.version();
  report.relaxedFirstLoadMs = firstLoadMs;
  report.relaxedBootMs = metrics.bootMs;
  for (const clip of clips) {
    const row = await runClip(page, clip, false);
    report.asr.push({ mode: "relaxed", clip: clip.id, seconds: clip.seconds, ...row });
    console.log("relaxed", clip.id, row.wallMs, row.metrics);
  }
  await browser.close();
}

{
  const { browser, page, firstLoadMs, metrics } = await open("simd");
  report.simdFirstLoadMs = firstLoadMs;
  report.simdBootMs = metrics.bootMs;
  report.simdMode = metrics.mode;
  for (const clip of clips) {
    const row = await runClip(page, clip, false);
    report.asr.push({ mode: "simd", clip: clip.id, seconds: clip.seconds, ...row });
    console.log("simd", clip.id, row.wallMs, row.metrics);
  }
  await browser.close();
}

{
  const { browser, page, firstLoadMs, metrics } = await open("relaxed");
  report.diarFirstLoadMs = firstLoadMs;
  report.diarBootMs = metrics.bootMs;
  for (const clip of clips) {
    const row = await runClip(page, clip, true);
    report.diar.push({ clip: clip.id, seconds: clip.seconds, ...row });
    console.log("diar", clip.id, row.wallMs, row.metrics);
  }
  await browser.close();
}

writeFileSync("/tmp/benchmark.json", JSON.stringify(report, null, 2));
console.log("wrote /tmp/benchmark.json");
