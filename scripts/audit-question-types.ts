/**
 * Audits question types for classes 6–12 and reports malformed payloads.
 *
 * Usage:
 *   npx tsx scripts/audit-question-types.ts [--fix]
 */

import { existsSync } from "node:fs";
import { PrismaClient, type QuestionType } from "@prisma/client";
import { stripHtml } from "../src/lib/questions";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = new PrismaClient();
const LEVELS = [6, 7, 8, 9, 10, 11, 12];
const fix = process.argv.includes("--fix");

type Shape = { options: number; parts: number };

function readShape(payload: unknown): Shape {
  if (!payload || typeof payload !== "object") return { options: 0, parts: 0 };
  const record = payload as Record<string, unknown>;
  const options = Array.isArray(record.options)
    ? record.options.filter(
        (option) => typeof option === "string" && stripHtml(option).length > 0,
      ).length
    : 0;
  const parts = Array.isArray(record.parts)
    ? record.parts.filter((part) => {
        if (!part || typeof part !== "object") return false;
        const text = (part as Record<string, unknown>).text;
        return typeof text === "string" && stripHtml(text).length > 0;
      }).length
    : 0;
  return { options, parts };
}

type Row = {
  id: string;
  type: QuestionType;
  groupKind: string | null;
  payload: unknown;
  fingerprint: string | null;
  classSubjectId: string;
  class: { level: number; name: string };
  subject: { name: string };
};

function rowLabel(row: Row) {
  return `class ${row.class.level} · ${row.subject.name}`;
}

async function main() {
  const rows = (await db.question.findMany({
    where: {
      deletedAt: null,
      class: { level: { in: LEVELS } },
    },
    select: {
      id: true,
      type: true,
      groupKind: true,
      payload: true,
      fingerprint: true,
      classSubjectId: true,
      class: { select: { level: true, name: true } },
      subject: { select: { name: true } },
    },
  })) as Row[];

  const counts = new Map<string, number>();
  const totals = new Map<string, number>();
  const seniorGroups: Row[] = [];
  const strayGroupKinds: Row[] = [];
  const malformed: { row: Row; reason: string }[] = [];
  const fixable: { row: Row; to: QuestionType }[] = [];
  const fingerprints = new Map<string, Row[]>();

  for (const row of rows) {
    const shape = readShape(row.payload);
    const countKey = `${row.class.level}|${row.class.name}|${row.subject.name}|${row.type}`;
    counts.set(countKey, (counts.get(countKey) ?? 0) + 1);
    totals.set(row.type, (totals.get(row.type) ?? 0) + 1);

    if (row.type === "GROUP") {
      seniorGroups.push(row);
      continue;
    }
    if (row.groupKind !== null) strayGroupKinds.push(row);

    if (row.fingerprint) {
      const key = `${row.classSubjectId}|${row.type}|${row.fingerprint}`;
      const group = fingerprints.get(key) ?? [];
      group.push(row);
      fingerprints.set(key, group);
    }

    if (row.type === "MCQ" && shape.options < 2) {
      if (shape.parts >= 1 && row.groupKind === null) {
        fixable.push({ row, to: "CQ" });
      } else {
        malformed.push({
          row,
          reason: `MCQ with ${shape.options} option(s) and ${shape.parts} part(s)`,
        });
      }
    } else if (row.type === "CQ" && shape.parts < 1) {
      if (shape.options >= 2 && row.groupKind === null) {
        fixable.push({ row, to: "MCQ" });
      } else {
        malformed.push({
          row,
          reason: `CQ with ${shape.parts} part(s) and ${shape.options} option(s)`,
        });
      }
    }
  }

  console.log(`Live questions in classes 6–12: ${rows.length}\n`);

  console.log("By class and subject:");
  const sortedCounts = [...counts.entries()].sort(([a], [b]) => {
    const [aL, aC, aS, aT] = a.split("|");
    const [bL, bC, bS, bT] = b.split("|");
    return (
      Number(aL) - Number(bL) ||
      aC.localeCompare(bC) ||
      aS.localeCompare(bS) ||
      aT.localeCompare(bT)
    );
  });
  for (const [key, count] of sortedCounts) {
    const [level, className, subjectName, type] = key.split("|");
    console.log(
      `  class ${level} · ${className} · ${subjectName} · ${type}: ${count}`,
    );
  }

  console.log("\nTotals by type:");
  for (const [type, count] of [...totals.entries()].sort()) {
    console.log(`  ${type}: ${count}`);
  }

  console.log(`\nSenior GROUP rows (must be none): ${seniorGroups.length}`);
  for (const row of seniorGroups) {
    console.log(`  ${row.id} · ${rowLabel(row)}`);
  }

  console.log(
    `\nNon-GROUP rows with groupKind set (must be none): ${strayGroupKinds.length}`,
  );
  for (const row of strayGroupKinds) {
    console.log(
      `  ${row.id} · ${rowLabel(row)} · ${row.type} · ${row.groupKind}`,
    );
  }

  console.log(`\nMalformed rows: ${malformed.length}`);
  for (const entry of malformed) {
    console.log(
      `  ${entry.row.id} · ${rowLabel(entry.row)} · ${entry.row.type} · ${entry.reason}`,
    );
  }

  console.log(`\nFixable rows: ${fixable.length}`);
  for (const entry of fixable) {
    console.log(
      `  ${entry.row.id} · ${rowLabel(entry.row)} · ${entry.row.type} → ${entry.to}`,
    );
  }

  const duplicateGroups = [...fingerprints.entries()].filter(
    ([, group]) => group.length > 1,
  );
  const duplicateRows = duplicateGroups.reduce(
    (sum, [, group]) => sum + group.length,
    0,
  );
  console.log(
    `\nDuplicate fingerprint groups: ${duplicateGroups.length} (${duplicateRows} rows)`,
  );
  for (const [, group] of duplicateGroups.slice(0, 20)) {
    const first = group[0];
    console.log(
      `  ${rowLabel(first)} · ${first.type} · ${group.length} rows: ${group
        .slice(0, 5)
        .map((row) => row.id)
        .join(", ")}${group.length > 5 ? ", …" : ""}`,
    );
  }
  if (duplicateGroups.length > 20) {
    console.log(`  … ${duplicateGroups.length - 20} more groups`);
  }

  if (fix) {
    let changed = 0;
    for (const entry of fixable) {
      await db.question.update({
        where: { id: entry.row.id },
        data: { type: entry.to },
      });
      changed += 1;
    }
    console.log(`\nFlipped ${changed} row(s).`);
  } else {
    console.log(
      `\nDry run: pass --fix to flip ${fixable.length} unambiguous row(s).`,
    );
  }
}

main()
  .catch((error) => {
    console.error("ERR", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
