// End-to-end smoke run for the critical tenant flows.
//
// Runs against an already-running server (next dev or next start) so the same
// code path a real browser takes is exercised:
//   1. an anonymous visitor is sent to the sign-in page
//   2. a teacher creates an MCQ and finds it in the library
//   3. the same teacher creates an exam, opens a paper builder through its
//      MCQ slot and adds the question
//   4. the head of institution finalises that paper (teachers cannot)
//   5. an institution user cannot reach the master dashboard
//
// Usage: npm run e2e
// Env: E2E_BASE_URL (default http://localhost:3000), E2E_EMAIL, E2E_PASSWORD,
//      E2E_HEAD_EMAIL, E2E_HEADED=1, CHROME_PATH.

import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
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
const EMAIL = process.env.E2E_EMAIL ?? "teacher@sunrise.edu";
const HEAD_EMAIL = process.env.E2E_HEAD_EMAIL ?? "head@sunrise.edu";
const PASSWORD = process.env.E2E_PASSWORD ?? "ChangeMe123!";
const HEADED = process.env.E2E_HEADED === "1";

const RUN_ID = `E2E-${Date.now().toString(36).toUpperCase()}`;
const QUESTION_MARKER = `Which option is correct? ${RUN_ID}`;
const EXAM_NAME = `E2E Exam ${RUN_ID}`;

const ARTIFACTS = path.join(
  "e2e",
  "artifacts",
  new Date().toISOString().replace(/[:.]/g, "-"),
);

const created = { questionId: null, examId: null, paperId: null };
const results = [];

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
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

async function clickByText(page, selector, text, { exact = false } = {}) {
  // A click before hydration reaches a dead node: React has not attached the
  // dialog's toggle yet. Wait for the matching node to carry React's props.
  await page.waitForFunction(
    (sel, needle, isExact) => {
      const normalise = (value) => (value ?? "").replace(/\s+/g, " ").trim();
      const match = [...document.querySelectorAll(sel)].find((node) => {
        const label = normalise(node.textContent);
        return isExact ? label === needle : label.includes(needle);
      });
      return Boolean(
        match && Object.keys(match).some((key) => key.startsWith("__react")),
      );
    },
    { timeout: 60000 },
    selector,
    text,
    exact,
  );

  const clicked = await page.evaluate(
    (sel, needle, isExact) => {
      const normalise = (value) => (value ?? "").replace(/\s+/g, " ").trim();
      const match = [...document.querySelectorAll(sel)].find((node) => {
        const label = normalise(node.textContent);
        return isExact ? label === needle : label.includes(needle);
      });
      if (!match) return false;
      match.scrollIntoView({ block: "center" });
      match.click();
      return true;
    },
    selector,
    text,
    exact,
  );
  if (!clicked) {
    throw new Error(`Could not find ${selector} with text "${text}".`);
  }
}

// React replaces server-rendered nodes during hydration, which drops any value
// written into them beforehand. Wait until the node carries React's internal
// props before interacting with it.
async function waitForHydration(page, selector) {
  await page.waitForFunction(
    (sel) => {
      const node = document.querySelector(sel);
      return Boolean(
        node && Object.keys(node).some((key) => key.startsWith("__react")),
      );
    },
    { timeout: 60000 },
    selector,
  );
}

async function typeIntoEditor(page, selector, text) {
  await page.waitForSelector(selector, { timeout: 60000 });
  await page.evaluate((sel) => {
    const node = document.querySelector(sel);
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }, selector);
  await page.keyboard.sendCharacter(text);
  const written = await page.evaluate(
    (sel, needle) => {
      const node = document.querySelector(sel);
      return Boolean(node && node.innerText.includes(needle));
    },
    selector,
    text,
  );
  if (!written) {
    throw new Error(`Typing into ${selector} produced no text.`);
  }
}

async function waitForText(page, text, timeout = 30000) {
  await page.waitForFunction(
    (needle) => (document.body?.innerText ?? "").includes(needle),
    { timeout },
    text,
  );
}

async function bodyText(page) {
  return page.evaluate(() => document.body?.innerText ?? "");
}

async function signIn(page, email = EMAIL) {
  await page.goto(`${BASE_URL}/login`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.waitForSelector("#email", { timeout: 60000 });
  await waitForHydration(page, "#email");
  await page.type("#email", email);
  await page.type("#password", PASSWORD);
  // The submit label follows the interface language, so click it by position.
  await waitForHydration(page, "button[type=submit]");
  await page.click("button[type=submit]");
  await page.waitForFunction(() => !window.location.pathname.startsWith("/login"), {
    timeout: 60000,
  });
  await page
    .waitForNetworkIdle({ idleTime: 800, timeout: 60000 })
    .catch(() => {});
  // Signing in applies the account's locale (or the platform default). Pin the
  // run to English so the text assertions below are independent of that.
  await page.setCookie({ name: "qp.locale", value: "en", url: BASE_URL });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page
    .waitForNetworkIdle({ idleTime: 800, timeout: 60000 })
    .catch(() => {});
}

async function scenario(name, fn) {
  const started = Date.now();
  process.stdout.write(`▶ ${name}\n`);
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    process.stdout.write(`  ✓ ${name} (${Date.now() - started}ms)\n`);
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - started, error });
    process.stdout.write(`  ✗ ${name}: ${error.message}\n`);
    throw error;
  }
}

async function captureFailure(page, name) {
  if (!page) return;
  try {
    await mkdir(ARTIFACTS, { recursive: true });
    const stem = name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    await page.screenshot({
      path: path.join(ARTIFACTS, `${stem}.png`),
      fullPage: true,
    });
    await writeFile(
      path.join(ARTIFACTS, `${stem}.html`),
      await page.content(),
      "utf8",
    );
    process.stdout.write(`  Screenshot and HTML saved to ${ARTIFACTS}\n`);
  } catch {
    // Best effort only.
  }
}

async function cleanup() {
  let PrismaClient;
  try {
    const mod = await import("@prisma/client");
    PrismaClient = mod.PrismaClient ?? mod.default?.PrismaClient;
  } catch {
    return;
  }
  if (!PrismaClient) return;

  const prisma = new PrismaClient();
  try {
    const papers = new Set();
    if (created.paperId) papers.add(created.paperId);
    if (created.examId) {
      const rows = await prisma.paper.findMany({
        where: { examId: created.examId },
        select: { id: true },
      });
      for (const row of rows) papers.add(row.id);
    }
    for (const paperId of papers) {
      await prisma.paperExport.deleteMany({ where: { paperId } });
      await prisma.paperVersion.deleteMany({ where: { paperId } });
      await prisma.paperItem.deleteMany({ where: { paperId } });
      await prisma.paperSection.deleteMany({ where: { paperId } });
      await prisma.paper.deleteMany({ where: { id: paperId } });
    }

    if (created.examId) {
      await prisma.examSlot.deleteMany({ where: { examId: created.examId } });
      await prisma.exam.deleteMany({ where: { id: created.examId } });
    }

    const questionIds = new Set();
    if (created.questionId) questionIds.add(created.questionId);
    const byMarker = await prisma.question.findMany({
      where: { payload: { path: ["stem"], string_contains: RUN_ID } },
      select: { id: true },
    });
    for (const row of byMarker) questionIds.add(row.id);
    for (const questionId of questionIds) {
      await prisma.paperItem.deleteMany({ where: { questionId } });
      await prisma.questionMedia.deleteMany({ where: { questionId } });
      await prisma.question.deleteMany({ where: { id: questionId } });
    }
    if (questionIds.size || papers.size || created.examId) {
      process.stdout.write(
        `  Cleaned up ${questionIds.size} questions, ${papers.size} papers, ${
          created.examId ? 1 : 0
        } exams.\n`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const executablePath = findChrome();
  process.stdout.write(`E2E run ${RUN_ID} against ${BASE_URL}\n`);
  process.stdout.write(`Browser: ${executablePath}\n`);

  const browser = await puppeteer.launch({
    executablePath,
    headless: !HEADED,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  let activePage = null;
  try {
    // 1. Anonymous visitor is redirected to sign in.
    {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      activePage = page;
      await scenario("anonymous visitor lands on sign in", async () => {
        await page.goto(`${BASE_URL}/home`, {
          waitUntil: "domcontentloaded",
          timeout: 60000,
        });
        await page.waitForFunction(
          () => window.location.pathname === "/login",
          { timeout: 60000 },
        );
        await page.waitForSelector("#email", { timeout: 60000 });
      });
      await context.close();
      activePage = null;
    }

    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    activePage = page;
    page.setDefaultTimeout(60000);

    await scenario("teacher signs in", async () => {
      await signIn(page);
      const text = await bodyText(page);
      if (!text.trim()) throw new Error("Signed-in page rendered no content.");
    });

    // 2. Question authoring golden path.
    let classChoice = null;
    let subjectChoice = null;

    await scenario("teacher adds an MCQ to the library", async () => {
      await page.goto(`${BASE_URL}/add`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      await page.waitForSelector('select[name="classId"]', { timeout: 60000 });
      await waitForHydration(page, 'select[name="classId"]');

      classChoice = await page.evaluate(() => {
        const select = document.querySelector('select[name="classId"]');
        const option = select && [...select.options].find((entry) => entry.value);
        if (!option) return null;
        const text = option.textContent.trim();
        // Options read "Bengali · English"; exam dialogs label chips by the
        // English name only.
        return { value: option.value, text, name: text.split(" · ").pop() };
      });
      if (!classChoice) throw new Error("No classes are available to author.");

      await page.select('select[name="classId"]', classChoice.value);
      await page.waitForFunction(
        () => {
          const select = document.querySelector('select[name="classSubjectId"]');
          return Boolean(
            select &&
              !select.disabled &&
              [...select.options].some((entry) => entry.value),
          );
        },
        { timeout: 60000 },
      );

      subjectChoice = await page.evaluate(() => {
        const select = document.querySelector('select[name="classSubjectId"]');
        const option = select && [...select.options].find((entry) => entry.value);
        if (!option) return null;
        const text = option.textContent.trim();
        return { value: option.value, text, name: text.split(" · ").pop() };
      });
      if (!subjectChoice) {
        throw new Error(
          `No subjects are mapped for class "${classChoice.text}".`,
        );
      }
      await page.select('select[name="classSubjectId"]', subjectChoice.value);
      await page.waitForFunction(
        () => Boolean(document.querySelector('input[name="subjectId"]')?.value),
        { timeout: 30000 },
      );

      await waitForHydration(
        page,
        '[contenteditable="true"][aria-label="Question text"]',
      );
      await typeIntoEditor(
        page,
        '[contenteditable="true"][aria-label="Question text"]',
        QUESTION_MARKER,
      );

      const options = {
        A: `${RUN_ID} option A`,
        B: `${RUN_ID} option B`,
        C: `${RUN_ID} option C`,
        D: `${RUN_ID} option D`,
      };
      for (const [key, value] of Object.entries(options)) {
        await typeIntoEditor(
          page,
          `[contenteditable="true"][aria-label="Option ${key}"]`,
          value,
        );
      }

      const synced = await page.evaluate((marker) => {
        const stem = document.querySelector('input[name="stem"]');
        const option = document.querySelector('input[name="option_0"]');
        return Boolean(
          stem &&
            option &&
            stem.value.includes(marker) &&
            option.value.includes(marker),
        );
      }, RUN_ID);
      if (!synced) {
        throw new Error("Typed content did not reach the submitted form fields.");
      }

      await clickByText(page, "button[type=submit]", "Add to library");
      await page.waitForFunction(
        () => window.location.search.includes("saved=1"),
        { timeout: 90000 },
      );
      await waitForText(page, "Question added to your library");
    });

    await scenario("the new question is searchable in the library", async () => {
      await page.goto(
        `${BASE_URL}/library?type=MCQ&origin=mine&q=${encodeURIComponent(
          RUN_ID,
        )}`,
        { waitUntil: "domcontentloaded", timeout: 60000 },
      );
      await waitForText(page, RUN_ID, 60000);
    });

    // 3. Exam -> paper -> finalise golden path.
    await scenario("teacher creates an exam", async () => {
      if (!classChoice || !subjectChoice) {
        throw new Error("Class and subject were not resolved in the earlier step.");
      }

      await page.goto(`${BASE_URL}/exams`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      await clickByText(page, "button", "Create Exam", { exact: true });
      await page.waitForSelector("#exam-name", { timeout: 60000 });
      await page.type("#exam-name", EXAM_NAME);

      await clickByText(page, 'button[aria-pressed]', classChoice.name, {
        exact: true,
      });

      const cellSelector = `[role="checkbox"][aria-label="${subjectChoice.name} for ${classChoice.name}"]`;
      await page.waitForSelector(cellSelector, { timeout: 60000 });
      await page.click(cellSelector);

      await page.waitForFunction(
        () => {
          const dialog = document.querySelector('[role="dialog"]');
          if (!dialog) return false;
          return [...dialog.querySelectorAll("button")].some(
            (button) =>
              button.textContent.trim() === "Create" && !button.disabled,
          );
        },
        { timeout: 60000 },
      );
      await clickByText(page, '[role="dialog"] button', "Create", {
        exact: true,
      });

      await page.waitForFunction(() => !document.querySelector("#exam-name"), {
        timeout: 90000,
      });

      await page.goto(`${BASE_URL}/exams`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      const href = await page.evaluate((name) => {
        const link = [...document.querySelectorAll('a[href^="/exams/"]')].find(
          (anchor) => anchor.textContent.trim() === name,
        );
        return link ? link.getAttribute("href") : null;
      }, EXAM_NAME);

      if (!href) throw new Error("The new exam is not listed.");
      created.examId = href.slice("/exams/".length);
    });

    await scenario("teacher builds a paper and the head finalises it", async () => {
      if (!created.examId) throw new Error("No exam id was captured.");

      await page.goto(`${BASE_URL}/exams/${created.examId}`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });

      const classSelector = `a[href^="/exams/${created.examId}?class="]`;
      await page.waitForSelector(classSelector, { timeout: 60000 });
      const classHref = await page.evaluate((selector) => {
        const link = document.querySelector(selector);
        return link ? link.getAttribute("href") : null;
      }, classSelector);
      if (!classHref) throw new Error("The exam has no class to open.");

      await page.goto(`${BASE_URL}${classHref}`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });

      const createSelector =
        '[data-slot-paper-type="MCQ"] a[href^="/create?slot="]';
      await page.waitForSelector(createSelector, {
        timeout: 60000,
      });

      const createHref = await page.evaluate((selector) => {
        const anchor = document.querySelector(selector);
        return anchor ? anchor.getAttribute("href") : null;
      }, createSelector);
      if (!createHref) throw new Error("No unstarted MCQ slot found.");

      await page.goto(`${BASE_URL}${createHref}`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      // A slot now opens the builder by creating its first question set.
      await clickByText(page, "button", "Create question set");
      await page.waitForFunction(
        () => /\/papers\/[^/]+\/edit$/.test(window.location.pathname),
        { timeout: 90000 },
      );
      created.paperId = await page.evaluate(
        () => window.location.pathname.split("/")[2] ?? null,
      );
      if (!created.paperId) throw new Error("Could not read the paper id.");

      const search = await page.waitForSelector(
        'input[aria-label="Search questions"]',
        { timeout: 60000 },
      );
      await search.click();
      await search.type(RUN_ID);

      await page.waitForFunction(
        (marker) =>
          [...document.querySelectorAll("li")].some((item) =>
            item.innerText.includes(marker),
          ),
        { timeout: 60000 },
        RUN_ID,
      );

      const added = await page.evaluate((marker) => {
        const item = [...document.querySelectorAll("li")].find((entry) =>
          entry.innerText.includes(marker),
        );
        if (!item) return false;
        const button = [...item.querySelectorAll("button")].find(
          (entry) => entry.textContent.trim() === "Add",
        );
        if (!button || button.disabled) return false;
        button.click();
        return true;
      }, RUN_ID);
      if (!added) throw new Error("The search result had no usable Add button.");

      await page.waitForFunction(
        (marker) =>
          [...document.querySelectorAll("li")].some((item) => {
            if (!item.innerText.includes(marker)) return false;
            return [...item.querySelectorAll("button")].some(
              (button) => button.textContent.trim() === "Added",
            );
          }),
        { timeout: 60000 },
        RUN_ID,
      );

      // paper.finalize belongs to the head, not the teacher: locking the
      // version is the head's approval step, so check the boundary here.
      const teacherCanFinalise = await page.evaluate(() =>
        [...document.querySelectorAll("button")].some(
          (button) => button.textContent.trim() === "Finalise",
        ),
      );
      if (teacherCanFinalise) {
        throw new Error("A teacher was offered the Finalise control.");
      }

      const headContext = await browser.createBrowserContext();
      const headPage = await headContext.newPage();
      headPage.setDefaultTimeout(60000);
      activePage = headPage;
      try {
        await signIn(headPage, HEAD_EMAIL);
        await headPage.goto(`${BASE_URL}/papers/${created.paperId}/edit`, {
          waitUntil: "domcontentloaded",
          timeout: 60000,
        });
        await clickByText(headPage, "button", "Finalise", { exact: true });
        await headPage.waitForSelector('[role="dialog"]', { timeout: 60000 });
        await clickByText(headPage, '[role="dialog"] button', "Finalise paper", {
          exact: true,
        });

        await headPage.waitForFunction(
          () =>
            ![...document.querySelectorAll("button")].some(
              (button) => button.textContent.trim() === "Finalise",
            ),
          { timeout: 90000 },
        );
        await waitForText(headPage, "Finalised", 60000);
      } finally {
        await headContext.close();
        activePage = page;
      }
    });

    // 4. Tenant users cannot reach the platform dashboard.
    await scenario("institution user is kept out of the master dashboard", async () => {
      await page.goto(`${BASE_URL}/master`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      await page.waitForFunction(
        () => !window.location.pathname.startsWith("/master"),
        { timeout: 60000 },
      );
      const pathname = await page.evaluate(() => window.location.pathname);
      if (pathname !== "/home") {
        throw new Error(`Expected /home after the denial, got ${pathname}.`);
      }
    });

    await context.close();
    activePage = null;
  } catch (error) {
    await captureFailure(activePage, results.at(-1)?.name ?? "run");
    process.exitCode = 1;
  } finally {
    await browser.close();
  }

  await cleanup();

  const failed = results.filter((entry) => !entry.ok);
  process.stdout.write(
    `\n${results.length - failed.length}/${results.length} scenarios passed.\n`,
  );
  if (failed.length) {
    for (const entry of failed) {
      process.stdout.write(`  ✗ ${entry.name}: ${entry.error.message}\n`);
    }
    process.exitCode = 1;
  }
}

await main();
