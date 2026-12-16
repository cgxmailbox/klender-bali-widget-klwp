import { chromium } from "playwright";
import fs from "fs";

const SOURCE = "https://kalenderbali.org/prevwidget.php?id=4";
const MAX_ATTEMPTS = 3;
const WAIT_MS = 45000;

function isBlocked(title, text) {
  return (
    /just a moment|tunggu sebentar|attention required/i.test(title) ||
    /cloudflare/i.test(text) ||
    /ray id/i.test(text) ||
    /verifikasi keamanan|memverifikasi bahwa anda bukan bot/i.test(text) ||
    /verify(ing)? you are (a )?human|checking your browser/i.test(text) ||
    /please wait while your request is being verified/i.test(text) ||
    /one moment,\s*please/i.test(text)
  );
}

async function fetchOnce(browser) {
  const context = await browser.newContext({
    locale: "id-ID",
    timezoneId: "Asia/Makassar",
    viewport: { width: 412, height: 915 },
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
  });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  });

  try {
    const page = await context.newPage();
    await page.goto(SOURCE, { waitUntil: "domcontentloaded", timeout: 90000 });

    const start = Date.now();
    let title = "";
    let rawText = "";

    while (Date.now() - start < WAIT_MS) {
      await page.waitForTimeout(3000);
      title = await page.title();
      rawText = await page.locator("body").innerText().catch(() => "");
      if (rawText.trim() && !isBlocked(title, rawText)) {
        return rawText;
      }
    }
    throw new Error("Masih halaman verifikasi Cloudflare setelah menunggu.");
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({
  headless: true,
  args: ["--disable-blink-features=AutomationControlled"]
});

try {
  let rawText = null;
  let lastError = null;

  for (let i = 1; i <= MAX_ATTEMPTS; i++) {
    try {
      console.log(`Percobaan ${i}/${MAX_ATTEMPTS}...`);
      rawText = await fetchOnce(browser);
      break;
    } catch (e) {
      lastError = e;
      console.log("Gagal:", e.message);
    }
  }

  if (rawText === null) {
    throw new Error(
      "Gagal mengambil data, today.txt tidak diubah. " + lastError?.message
    );
  }

  const lines = rawText
    .split(/\r?\n/)
    .map(s => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);

  if (!lines.length) {
    throw new Error("Widget tidak menghasilkan teks.");
  }

  const display = lines.join(" ");

  if (
    display.length < 8 ||
    isBlocked("", display) ||
    /error|forbidden|access denied|captcha/i.test(display)
  ) {
    throw new Error("Isi widget tidak valid: " + display.slice(0, 150));
  }

  const data = {
    source: "KalenderBali.org widget id=4",
    source_url: SOURCE,
    timezone: "Asia/Makassar",
    generated_at: new Date().toISOString(),
    display,
    raw_lines: lines
  };

  fs.writeFileSync("today.txt", display + "\n", "utf8");
  fs.writeFileSync("today.json", JSON.stringify(data, null, 2) + "\n", "utf8");

  console.log("Berhasil:");
  console.log(display);
} finally {
  await browser.close();
}