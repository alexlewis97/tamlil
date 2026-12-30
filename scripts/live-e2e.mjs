import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const base = "https://tamlil-tinyasr.vercel.app";
const out = "/opt/cursor/artifacts";
mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage();
const requests = [];
const failures = [];
page.on("request", (req) => requests.push(req.url()));
page.on("response", (res) => {
  if (res.status() >= 400) failures.push(`${res.status()} ${res.url()}`);
});
page.on("pageerror", (err) => console.error("PAGEERROR", err.message));
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("CONSOLE", msg.text());
});

await page.setViewport({ width: 1280, height: 900 });
const t0 = Date.now();
await page.goto(base, { waitUntil: "networkidle0", timeout: 120000 });
await page.waitForFunction(() => /מוכן|Ready/.test(document.querySelector("[data-testid=status]")?.textContent || ""), { timeout: 120000 });
console.log("boot_ms", Date.now() - t0);
console.log("diar_default", await page.$eval("[data-testid=diarize]", (el) => el.checked));

async function pick(lang, diarize) {
  await page.evaluate((lang, diarize) => {
    const boxes = [...document.querySelectorAll("input[type=checkbox]")];
    if (boxes[0]?.checked) boxes[0].click();
    const diar = document.querySelector("[data-testid=diarize]");
    if (diar && diar.checked !== diarize) diar.click();
    const sel = document.querySelector("select");
    sel.value = lang;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  }, lang, diarize);
}

async function transcribe(file, label) {
  const input = await page.$("[data-testid=file]");
  const started = Date.now();
  await input.uploadFile(file);
  await page.waitForFunction(() => {
    const text = document.querySelector("[data-testid=status]")?.textContent || "";
    return /הסתיים|Done|לא זוהה|No speech|לא ניתן|could not|Error|שגיאה|נכשל|missing|failed/i.test(text);
  }, { timeout: 300000 });
  const status = await page.$eval("[data-testid=status]", (el) => el.textContent);
  const transcript = await page.$eval("[data-testid=transcript]", (el) => el.textContent);
  console.log(label, "ms", Date.now() - started);
  console.log(label, "status", status);
  console.log(label, "transcript", transcript);
  return { status, transcript };
}

await pick("he", false);
const he = await transcribe("/tmp/samples/he-fleurs.wav", "he");
await page.screenshot({ path: `${out}/live-hebrew.png` });

await pick("en", true);
const diar = await transcribe("/tmp/samples/two-en.wav", "diar");
const speakers = await page.$$eval(".speakers input", (els) => els.map((el) => el.value));
const colors = await page.$$eval("[data-testid=transcript] .word", (els) => [...new Set(els.map((el) => el.style.color).filter(Boolean))]);
console.log("speakers", speakers);
console.log("colors", colors);
await page.screenshot({ path: `${out}/live-diarization.png` });

const diarReqs = requests.filter((u) => u.includes("/diar/"));
console.log("diar_requests", diarReqs);
console.log("http_failures", failures);

const heOk = /[\u0590-\u05FF]{8,}/.test(he.transcript || "") && /הסתיים|Done/.test(he.status || "");
const diarOk = /הסתיים|Done/.test(diar.status || "") && speakers.length >= 2 && colors.length >= 2;
const partsOk = diarReqs.some((u) => u.endsWith("model_quantized.onnx_data.part0")) && diarReqs.some((u) => u.endsWith("model_quantized.onnx_data.part1"));
const third = requests.filter((u) => /huggingface|jsdelivr/i.test(u));
console.log("RESULT", { heOk, diarOk, partsOk, third: third.length, failures: failures.length });
await browser.close();
if (!heOk || !diarOk || !partsOk || third.length) process.exit(1);
