import { existsSync } from "node:fs";
import path from "node:path";
import puppeteer, { type Browser } from "puppeteer-core";
import { logger } from "@/lib/logger";
import {
  PRINT_MARGIN_BOX,
  type PrintMargin,
  type PrintPaperSize,
} from "@/lib/pdf/print-options";

const WINDOWS_CHROME = [
  process.env.CHROME_PATH,
  process.env.PUPPETEER_EXECUTABLE_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  process.env.LOCALAPPDATA
    ? path.join(
        process.env.LOCALAPPDATA,
        "Google",
        "Chrome",
        "Application",
        "chrome.exe",
      )
    : null,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];

const OTHER_CHROME = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

function findChrome() {
  for (const candidate of [...WINDOWS_CHROME, ...OTHER_CHROME]) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

let browserPromise: Promise<Browser> | null = null;

async function getBrowser() {
  if (!browserPromise) {
    const executablePath = findChrome();
    if (!executablePath) {
      throw new Error(
        "No Chrome or Edge executable found. Set CHROME_PATH to enable PDF export.",
      );
    }
    browserPromise = puppeteer
      .launch({
        executablePath,
        headless: true,
        args: ["--disable-dev-shm-usage", "--font-render-hinting=none"],
      })
      .then((browser) => {
        browser.on("disconnected", () => {
          browserPromise = null;
        });
        return browser;
      })
      .catch((error) => {
        browserPromise = null;
        throw error;
      });
  }
  return browserPromise;
}

const FOOTER_TEMPLATE = `<div style="width:100%;padding:0 14mm;font-family:Arial,Helvetica,sans-serif;font-size:8px;color:#555;display:flex;justify-content:flex-end;">
<span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span>
</div>`;

export async function renderPaperPdf(
  url: string,
  options: {
    landscape?: boolean;
    paperSize?: PrintPaperSize;
    margin?: PrintMargin;
  } = {},
): Promise<Uint8Array> {
  const browser = await getBrowser();
  const page = await browser.newPage();

  try {
    await page.setViewport({ width: 1240, height: 1754 });
    const response = await page.goto(url, {
      waitUntil: "networkidle0",
      timeout: 60_000,
    });
    if (!response || !response.ok()) {
      throw new Error(
        `Print page responded with ${response ? response.status() : "no response"}.`,
      );
    }

    const expectedPath = new URL(url).pathname;
    const landedPath = new URL(page.url()).pathname;
    if (landedPath !== expectedPath) {
      throw new Error("The print page redirected before it could be rendered.");
    }

    await page.emulateMediaType("print");
    await page.evaluate(() =>
      document.fonts.ready.then(
        () =>
          new Promise<boolean>((resolve) => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(true)),
            );
          }),
      ),
    );

    const marginBox = PRINT_MARGIN_BOX[options.margin ?? "normal"];
    const pdf = await page.pdf({
      format: options.paperSize ?? "A4",
      landscape: options.landscape === true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<div></div>",
      footerTemplate: FOOTER_TEMPLATE,
      margin: {
        top: marginBox.top,
        bottom: marginBox.bottom,
        left: marginBox.left,
        right: marginBox.right,
      },
      timeout: 60_000,
    });

    return new Uint8Array(pdf);
  } finally {
    await page.close().catch(() => undefined);
  }
}

export async function renderHtmlPdf(html: string): Promise<Uint8Array> {
  const browser = await getBrowser();
  const page = await browser.newPage();

  try {
    await page.setViewport({ width: 1240, height: 1754 });
    await page.setContent(html, { waitUntil: "load", timeout: 60_000 });
    await page.emulateMediaType("print");
    await page.evaluate(() =>
      document.fonts.ready.then(
        () =>
          new Promise<boolean>((resolve) => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(true)),
            );
          }),
      ),
    );

    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: {
        top: "10mm",
        bottom: "10mm",
        left: "10mm",
        right: "10mm",
      },
      timeout: 60_000,
    });

    return new Uint8Array(pdf);
  } finally {
    await page.close().catch(() => undefined);
  }
}

export async function closePdfBrowser() {
  const active = browserPromise;
  browserPromise = null;
  if (!active) return;
  try {
    const browser = await active;
    await browser.close();
  } catch (error) {
    logger.error("pdf.browser_close_failed", error);
  }
}
