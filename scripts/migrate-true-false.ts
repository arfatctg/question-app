/**
 * Converts the old true/false question payload (a statement plus four answer
 * options, of which two were real) into the short-written layout: one question
 * text and an optional answer holding True/False.
 *
 * Old:  { stem, options: ["<p>True</p>", "<p>False</p>"], correctIndex }
 * New:  { stem: "", parts: [{ key: "a", text: stem, marks, answer }] }
 * and the stored question type changes from MCQ to CQ, matching shape "pair".
 *
 * The registry row itself (primary_section_types.key = 'true_false') must have
 * shape PAIR; run `npx tsx scripts/seed-question-types.ts --apply --relabel`
 * after this script (or before — the question conversion does not depend on it).
 *
 * Usage:
 *   npx tsx scripts/migrate-true-false.ts            (dry run)
 *   npx tsx scripts/migrate-true-false.ts --apply
 */

import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { buildSearchText } from "../src/lib/questions";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = new PrismaClient();
const apply = process.argv.includes("--apply");

type OldPayload = {
  stem?: unknown;
  options?: unknown;
  correctIndex?: unknown;
  explanation?: unknown;
};

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function main() {
  console.log(`${apply ? "APPLY" : "DRY RUN"} · true_false → pair layout`);

  const rows = await db.question.findMany({
    where: { questionTypeKey: "true_false" },
    select: { id: true, type: true, marks: true, payload: true, deletedAt: true },
  });

  const pending: {
    id: string;
    type: string;
    payload: { stem: string; parts: { key: string; text: string; marks: number; answer: string }[] };
    searchText: string;
    deleted: boolean;
  }[] = [];
  let alreadyNew = 0;
  let unusable = 0;

  for (const row of rows) {
    const payload = (row.payload ?? {}) as OldPayload & { parts?: unknown };
    if (Array.isArray(payload.parts)) {
      alreadyNew += 1;
      continue;
    }
    const stem = text(payload.stem).trim();
    const options = Array.isArray(payload.options) ? payload.options.map(text) : [];
    const correctIndex =
      typeof payload.correctIndex === "number" ? payload.correctIndex : 0;
    const answer = options[correctIndex]?.trim() || "<p>False</p>";
    if (!stem) {
      unusable += 1;
      continue;
    }
    const marks = typeof row.marks === "number" && row.marks > 0 ? row.marks : 1;
    const next = {
      stem: "",
      parts: [{ key: "a", text: stem, marks, answer }],
    };
    pending.push({
      id: row.id,
      type: row.type,
      payload: next,
      searchText: buildSearchText("CQ", next),
      deleted: row.deletedAt !== null,
    });
  }

  console.log(
    `Rows: ${rows.length} · to convert: ${pending.length} · already new layout: ${alreadyNew} · skipped (no statement): ${unusable}`,
  );
  for (const row of pending.slice(0, 5)) {
    console.log(
      `  ${row.id} · ${row.type} → CQ · "${row.payload.parts[0].text.slice(0, 70)}" · answer ${row.payload.parts[0].answer}`,
    );
  }

  if (!apply) {
    console.log("\nDry run: pass --apply to write these changes.");
    return;
  }

  let done = 0;
  for (const row of pending) {
    await db.question.update({
      where: { id: row.id },
      data: {
        type: "CQ",
        payload: row.payload,
        searchText: row.searchText,
      },
    });
    done += 1;
    if (done % 50 === 0 || done === pending.length) {
      console.log(`  converted ${done}/${pending.length}`);
    }
  }
  console.log(`\nDone: ${done} question(s) converted.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
