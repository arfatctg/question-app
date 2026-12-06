// Accessibility audit for the signed-in app.
//
// Loads axe-core into every page and reports WCAG 2.1 A/AA violations, so a
// regression shows up in CI instead of in a user's screen reader.
//
// Usage: npm run a11y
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
  `a11y-${new Date().toISOString().replace(/[:.]/g, "-")}`,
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
      { name: "exam detail", path: "/exams", follow: 'a[href^="/exams/"]' },
      {
        name: "exam class",
        path: "/exams",
        follow: [
          'a[href^="/exams/"]',
          'a[href^="/exams/"][href*="?class="]',
        ],
      },
      { name: "papers", path: "/papers" },
      { name: "paper editor", path: "/papers", follow: 'a[href^="/papers/"]' },
      { name: "create", path: "/create" },
      { name: "institute", path: "/institute" },
      { name: "profile", path: "/profile" },
      { name: "settings", path: "/settings" },
      { name: "subscription", path: "/settings/subscription" },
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
      { name: "master plans", path: "/master/plans" },
      { name: "master questions", path: "/master/questions" },
      { name: "master taxonomy", path: "/master/taxonomy" },
      { name: "master staff", path: "/master/staff" },
      { name: "master roles", path: "/master/roles" },
      { name: "master imports", path: "/master/imports" },
      { name: "master audit", path: "/master/audit" },
      { name: "master settings", path: "/master/settings" },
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

async function auditPath(page, target, axeSource) {
  await page.goto(`${BASE_URL}${target.path}`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page
    .waitForNetworkIdle({ idleTime: 500, timeout: 20000 })
    .catch(() => {});

  if (target.follow) {
    const selectors = Array.isArray(target.follow)
      ? target.follow
      : [target.follow];
    for (const selector of selectors) {
      const href = await page.evaluate((nextSelector) => {
        const anchor = document.querySelector(nextSelector);
        return anchor ? anchor.getAttribute("href") : null;
      }, selector);
      if (!href) return { skipped: "no matching link found" };
      await page.goto(`${BASE_URL}${href}`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      await page
        .waitForNetworkIdle({ idleTime: 500, timeout: 20000 })
        .catch(() => {});
    }
  }

  await page.evaluate(axeSource);
  await page.waitForFunction(() => Boolean(window.axe), { timeout: 20000 });

  const result = await page.evaluate(async () => {
    const outcome = await window.axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"],
      },
    });
    return outcome.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.slice(0, 5).map((node) => ({
        target: node.target,
        summary: node.failureSummary,
      })),
      count: violation.nodes.length,
    }));
  });

  return { result, url: new URL(page.url()).pathname };
}

async function main() {
  const axeSource = await readFile(
    path.join(process.cwd(), "node_modules", "axe-core", "axe.min.js"),
    "utf8",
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

      for (const target of audit.pages) {
        const outcome = await auditPath(page, target, axeSource);

        if (outcome.skipped) {
          process.stdout.write(`- ${target.name} (${target.path}) skipped: ${outcome.skipped}\n`);
          report.push({
            account: audit.account,
            page: target.path,
            skipped: outcome.skipped,
            violations: [],
          });
          continue;
        }

        const { result, url } = outcome;

        if (result.length) {
          failures += result.length;
          process.stdout.write(`✗ ${target.name} (${url})\n`);
          for (const violation of result) {
            process.stdout.write(
              `    [${violation.impact}] ${violation.id} × ${violation.count} — ${violation.help}\n`,
            );
          }
        } else {
          process.stdout.write(`✓ ${target.name} (${url})\n`);
        }

        report.push({
          account: audit.account,
          page: url,
          violations: result,
        });
      }

      await context.close();
    }
  } finally {
    await browser.close();
  }

  await writeFile(
    path.join(ARTIFACTS, "report.json"),
    JSON.stringify(report, null, 2),
    "utf8",
  );

  process.stdout.write(
    failures
      ? `\n${failures} violation types found. Report: ${ARTIFACTS}\n`
      : "\nNo WCAG 2.1 A/AA violations found.\n",
  );
  if (failures) process.exitCode = 1;
}

await main();
