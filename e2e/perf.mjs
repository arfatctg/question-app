// Performance budget check for the key signed-in routes.
//
// Each page is loaded once to warm the dev server's compilation cache, then
// measured on a second load with the browser cache disabled. Metrics are
// compared against e2e/perf-budgets.json and a non-zero exit code fails the run.
//
// Usage: npm run perf
// Env: E2E_BASE_URL, E2E_EMAIL, E2E_PASSWORD, E2E_MASTER_EMAIL,
//      E2E_MASTER_PASSWORD, CHROME_PATH

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import puppeteer from "puppeteer-core";

try {
  process.loadEnvFile(".env");
} catch {
  // Variables may already be exported by the caller.
}

const BASE_URL = (process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(
  /\/+$/,
  "",
);
const HEADED = process.env.E2E_HEADED === "1";

const ARTIFACTS = path.join(
  "e2e",
  "artifacts",
  `perf-${new Date().toISOString().replace(/[:.]/g, "-")}`,
);

const AUDITS = [
  {
    account: "institution",
    email: process.env.E2E_EMAIL ?? "head@sunrise.edu",
    password: process.env.E2E_PASSWORD ?? "ChangeMe123!",
    pages: [
      { name: "home", path: "/home" },
      { name: "add", path: "/add" },
      { name: "library", path: "/library" },
      { name: "exams", path: "/exams" },
      { name: "papers", path: "/papers" },
      { name: "create", path: "/create" },
      { name: "team", path: "/settings/team" },
    ],
  },
  {
    account: "master",
    email: process.env.E2E_MASTER_EMAIL ?? "admin@questionpaper.app",
    password: process.env.E2E_MASTER_PASSWORD ?? "ChangeMe123!",
    pages: [
      { name: "master home", path: "/master" },
      { name: "master institutions", path: "/master/institutions" },
      { name: "master subscriptions", path: "/master/subscriptions" },
    ],
  },
];

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      "No Chrome/Edge binary found. Set CHROME_PATH to a Chromium executable.",
    );
  }
  return found;
}

async function signIn(page, email, password) {
  await page.goto(`${BASE_URL}/login`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.waitForSelector("#email", { timeout: 60000 });
  await page.waitForFunction(
    () =>
      Object.keys(document.querySelector("#email")).some((key) =>
        key.startsWith("__react"),
      ),
    { timeout: 60000 },
  );
  await page.type("#email", email);
  await page.type("#password", password);
  await page.click("button[type=submit]");
  await page.waitForFunction(
    () => !window.location.pathname.startsWith("/login"),
    { timeout: 60000 },
  );
}

async function visit(page, url) {
  await page.goto(url, { waitUntil: "networkidle2", timeout: 60000 });
  await page
    .waitForNetworkIdle({ idleTime: 500, timeout: 20000 })
    .catch(() => {});
}

async function measure(page) {
  return page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const resources = performance.getEntriesByType("resource");
    const transferBytes =
      (nav?.transferSize ?? 0) +
      resources.reduce((sum, entry) => sum + (entry.transferSize ?? 0), 0);
    const decodedBytes =
      (nav?.decodedBodySize ?? 0) +
      resources.reduce((sum, entry) => sum + (entry.decodedBodySize ?? 0), 0);

    return {
      ttfbMs: Math.round(nav ? nav.responseStart - nav.startTime : 0),
      serverMs: Math.round(
        nav ? nav.responseEnd - nav.requestStart : 0,
      ),
      domContentLoadedMs: Math.round(nav?.domContentLoadedEventEnd ?? 0),
      loadMs: Math.round(nav?.loadEventEnd ?? 0),
      transferKb: Math.round(transferBytes / 1024),
      decodedKb: Math.round(decodedBytes / 1024),
      requests: resources.length + 1,
      domNodes: document.getElementsByTagName("*").length,
    };
  });
}

async function main() {
  const budgets = JSON.parse(
    await readFile(path.join("e2e", "perf-budgets.json"), "utf8"),
  );

  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: !HEADED,
    args: ["--no-sandbox"],
    defaultViewport: { width: 1280, height: 900 },
  });

  let failures = 0;
  const report = [];

  try {
    await mkdir(ARTIFACTS, { recursive: true });

    for (const audit of AUDITS) {
      process.stdout.write(`\n${audit.account} (${audit.email})\n`);
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      page.setDefaultTimeout(60000);
      await signIn(page, audit.email, audit.password);

      // Warm the server so the numbers reflect the app, not first-time compiles.
      for (const target of audit.pages) {
        await visit(page, `${BASE_URL}${target.path}`);
      }

      await page.setCacheEnabled(false);

      for (const target of audit.pages) {
        await visit(page, `${BASE_URL}${target.path}`);
        const metrics = await measure(page);

        const overBudget = Object.entries(budgets).filter(
          ([key, limit]) =>
            typeof metrics[key] === "number" && metrics[key] > limit,
        );

        if (overBudget.length) {
          failures += overBudget.length;
          process.stdout.write(`✗ ${target.name} (${target.path})\n`);
          for (const [key, limit] of overBudget) {
            process.stdout.write(
              `    ${key} ${metrics[key]} > budget ${limit}\n`,
            );
          }
        } else {
          process.stdout.write(`✓ ${target.name} (${target.path})\n`);
        }

        process.stdout.write(
          `    ttfb ${metrics.ttfbMs}ms · server ${metrics.serverMs}ms · dcl ${metrics.domContentLoadedMs}ms · load ${metrics.loadMs}ms · transfer ${metrics.transferKb}KB (${metrics.decodedKb}KB decoded) · ${metrics.requests} requests · ${metrics.domNodes} nodes\n`,
        );

        report.push({
          account: audit.account,
          page: target.path,
          metrics,
          overBudget: overBudget.map(([key, limit]) => ({
            key,
            value: metrics[key],
            limit,
          })),
        });
      }

      await context.close();
    }
  } finally {
    await browser.close();
  }

  await writeFile(
    path.join(ARTIFACTS, "report.json"),
    JSON.stringify({ budgets, results: report }, null, 2),
    "utf8",
  );

  process.stdout.write(
    failures
      ? `\n${failures} budget overruns. Report: ${ARTIFACTS}\n`
      : "\nAll pages within performance budgets.\n",
  );
  if (failures) process.exitCode = 1;
}

await main();
