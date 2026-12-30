import puppeteer from "puppeteer-core";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const base = process.env.BASE || "http://127.0.0.1:4173";
const outDir = "/tmp/e2e-out";
mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"],
});

const page = await browser.newPage();
const requests = [];
page.on("request", (req) => requests.push(req.url()));
page.on("pageerror", (err) => console.error("PAGEERROR", err.message));
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("CONSOLE", msg.text());
});

await page.setViewport({ width: 1280, height: 900 });
const t0 = Date.now();
await page.goto(base, { waitUntil: "networkidle0", timeout: 60000 });
await page.waitForFunction(() => {
  const el = document.querySelector("[data-testid=status]");
  return el && /מוכן|Ready/.test(el.textContent || "");
}, { timeout: 60000 });
console.log("boot_ms", Date.now() - t0);
console.log("diar_default", await page.$eval("[data-testid=diarize]", (el) => el.checked));

async function pickLanguage(lang) {
  await page.evaluate((lang) => {
    const boxes = [...document.querySelectorAll("input[type=checkbox]")];
    if (boxes[0]?.checked) boxes[0].click();
    const sel = document.querySelector("select");
    sel.value = lang;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  }, lang);
}

async function transcribe(file, label) {
  const input = await page.$("[data-testid=file]");
  const started = Date.now();
  await input.uploadFile(file);
  await page.waitForFunction(() => {
    const text = document.querySelector("[data-testid=status]")?.textContent || "";
    return /הסתיים|Done|לא זוהה|No speech|לא ניתן|could not|Error|שגיאה|נכשל|missing/.test(text);
  }, { timeout: 180000 });
  const status = await page.$eval("[data-testid=status]", (el) => el.textContent);
  const transcript = await page.$eval("[data-testid=transcript]", (el) => el.textContent);
  console.log(label, "ms", Date.now() - started);
  console.log(label, "status", status);
  console.log(label, "transcript", transcript);
  return { status, transcript };
}

await pickLanguage("he");
const he = await transcribe("/tmp/samples/he-fleurs.wav", "he");

await pickLanguage("en");
const en = await transcribe("/tmp/samples/en-fleurs.wav", "en");

const seek = await page.evaluate(async () => {
  const word = document.querySelector("[data-testid=transcript] .word");
  const player = document.querySelector("[data-testid=player]");
  if (!word || !player) return { ok: false };
  const start = Number(word.getAttribute("data-start") || "0");
  word.click();
  await new Promise((r) => setTimeout(r, 500));
  return { ok: Math.abs(player.currentTime - start) < 0.45, currentTime: player.currentTime, start };
});
console.log("seek", seek);

const client = await page.createCDPSession();
await client.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: outDir });
await page.click('button[aria-label="ייצוא"], button[aria-label="Export"]');
await page.waitForSelector(".exports button");
await page.click(".exports button");
await new Promise((r) => setTimeout(r, 700));
const srtName = readdirSync(outDir).find((name) => name.endsWith(".srt"));
const srt = srtName ? readFileSync(`${outDir}/${srtName}`, "utf8") : "";
console.log("srt", srt.slice(0, 180));

const diarDefault = await page.$eval("[data-testid=diarize]", (el) => el.checked);
const diar = await transcribe("/tmp/samples/two-en.wav", "diar");
const speakers = await page.$$eval(".speakers input", (els) => els.map((el) => el.value));
const colors = await page.$$eval("[data-testid=transcript] .word", (els) => [...new Set(els.map((el) => el.style.color).filter(Boolean))]);
const speakerCount = await page.$eval("[data-testid=speaker-count]", (el) => el.textContent);
const speakerLabels = await page.$$eval("[data-testid=speaker-label]", (els) => els.map((el) => el.textContent));
console.log("speakers", speakers, "colors", colors, "count", speakerCount, "labels", speakerLabels);

for (const name of readdirSync(outDir)) {
  if (name.endsWith(".srt") || name.endsWith(".txt") || name.endsWith(".vtt") || name.endsWith(".md")) {
    // keep previous downloads; new ones overwrite same basename
  }
}
await page.$$eval(".exports button", (buttons) => {
  const srtBtn = buttons.find((b) => b.textContent === "SRT");
  srtBtn?.click();
});
await new Promise((r) => setTimeout(r, 700));
const diarSrt = readFileSync(`${outDir}/two-en.srt`, "utf8");
console.log("diar_srt", diarSrt.slice(0, 240));

await page.evaluate(() => {
  document.querySelector(".sheet-back:not([hidden])")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const btn = [...document.querySelectorAll("button")].find((b) => b.textContent === "EN");
  btn?.click();
});
await page.waitForFunction(() => document.documentElement.lang === "en" && document.documentElement.dir === "ltr");
await page.evaluate(() => {
  document.querySelector('button[aria-label="Export"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await page.waitForSelector(".exports button");
await page.$$eval(".exports button", (buttons) => {
  buttons.find((b) => b.textContent === "New")?.click();
});
await page.waitForSelector("[data-testid=hero-line]");
const englishHero = await page.$eval("[data-testid=hero-line]", (el) => el.textContent);
console.log("english_hero", englishHero);

const third = requests.filter((u) => /huggingface|jsdelivr|googleapis|gstatic|cdn\./i.test(u));
console.log("third_party", third);
writeFileSync("/tmp/e2e-out/requests.txt", requests.join("\n"));

const heOk = /[\u0590-\u05FF]{8,}/.test(he.transcript || "") && !/יופיע כאן/.test(he.transcript || "");
const enOk = /satellite/i.test(en.transcript || "");
const srtOk = /-->/.test(srt) && /satellite/i.test(srt);
const diarOk = diarDefault && speakers.length >= 2 && colors.length >= 2 && speakerLabels.length >= 2 && /Speaker 1:|דובר 1:/.test(diarSrt) && /Speaker 2:|דובר 2:/.test(diarSrt);
const langOk = englishHero === "Record a conversation, or upload one.";
console.log("RESULT", { heOk, enOk, seek: seek.ok, srtOk, diarOk, langOk, third: third.length });
await browser.close();
if (!heOk || !enOk || !seek.ok || !srtOk || !diarOk || !langOk || third.length) process.exit(1);
