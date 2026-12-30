import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const out = "/opt/cursor/artifacts";
mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu"],
});

async function shot(name, viewport, ui, file, lang, diarize) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  await page.goto("http://127.0.0.1:4173", { waitUntil: "networkidle0" });
  await page.evaluate((ui) => localStorage.setItem("hakaldan.lang", ui), ui);
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForFunction(() => /מוכן|Ready/.test(document.querySelector("[data-testid=status]")?.textContent || ""), { timeout: 60000 });
  if (file) {
    await page.evaluate((lang, diarize) => {
      const boxes = [...document.querySelectorAll("input[type=checkbox]")];
      if (boxes[0]?.checked) boxes[0].click();
      const diar = document.querySelector("[data-testid=diarize]");
      if (diar && diar.checked !== diarize) diar.click();
      const sel = document.querySelector("select");
      sel.value = lang;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }, lang, diarize);
    const input = await page.$("[data-testid=file]");
    await input.uploadFile(file);
    await page.waitForFunction(() => /הסתיים|Done/.test(document.querySelector("[data-testid=status]")?.textContent || ""), { timeout: 180000 });
    await page.evaluate(() => document.querySelector("[data-testid=speaker-count]")?.scrollIntoView({ block: "start" }));
  }
  await page.screenshot({ path: `${out}/${name}`, fullPage: false });
  await page.close();
  console.log("saved", name);
}

await shot("hakaldan-desktop-he.png", { width: 1280, height: 900 }, "he", "/tmp/samples/he-fleurs.wav", "he", true);
await shot("hakaldan-desktop-en.png", { width: 1280, height: 900 }, "en", "/tmp/samples/en-fleurs.wav", "en", true);
await shot("hakaldan-phone-he.png", { width: 390, height: 844, isMobile: true }, "he", "/tmp/samples/he-fleurs.wav", "he", true);
await shot("hakaldan-phone-en.png", { width: 390, height: 844, isMobile: true }, "en", "/tmp/samples/en-fleurs.wav", "en", true);
await shot("hakaldan-desktop-speakers.png", { width: 1280, height: 900 }, "he", "/tmp/samples/interview-6m.wav", "en", true);
await shot("hakaldan-phone-speakers.png", { width: 390, height: 844, isMobile: true }, "he", "/tmp/samples/interview-6m.wav", "en", true);
await browser.close();
