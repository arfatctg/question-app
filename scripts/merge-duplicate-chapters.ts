/**
 * Merges the imported "অধ্যায় N - <title>" chapters into their plain curriculum
 * counterparts for classes 6–12 (primary excluded).
 *
 * A pair is merged when:
 *   - the names match exactly after removing the "অধ্যায় N -" prefix and all
 *     spaces/punctuation (typos aside, the same chapter), or
 *   - the prefixed chapter's number equals the plain chapter's order and the
 *     two names are at least 60% similar (bigram Dice), which covers the
 *     spelling variants like "মুন্ডল"/"মুণ্ডল" and "বিবর্তন"/"বির্বতন".
 *
 * Questions, lessons, book links and paper-item snapshots move to the plain
 * chapter; the prefixed row is deleted. The plain chapter keeps its name and
 * order. Prefixed chapters that are genuinely separate (extra syllabus
 * chapters, higher-math, physical education, class 6 science, SSC question
 * buckets) are left untouched.
 *
 * Usage:
 *   npx tsx scripts/merge-duplicate-chapters.ts            (dry run)
 *   npx tsx scripts/merge-duplicate-chapters.ts --apply
 */

import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = new PrismaClient();
const apply = process.argv.includes("--apply");
const MIN_LEVEL = 6;
const MAX_LEVEL = 12;
const MIN_SIMILARITY = 0.6;

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
const PREFIX = /^\s*অধ্যায়\s*[-–—:.]*\s*[০-৯0-9]*\s*[-–—:.]*\s*/;
const NUMBER = /^\s*অধ্যায়\s*([০-৯0-9]+)/;

function toDigit(ch: string): string {
  const index = BN_DIGITS.indexOf(ch);
  return String(index >= 0 ? index : Number(ch));
}

function normalize(title: string): string {
  return title
    .normalize("NFC")
    .replace(PREFIX, "")
    .replace(/[০-৯0-9]/g, toDigit)
    .replace(/[^ঀ-৿a-zA-Z0-9]/g, "")
    .toLowerCase();
}

function prefixNumber(title: string): number | null {
  const match = title.match(NUMBER);
  if (!match) return null;
  const value = Number([...match[1]].map(toDigit).join(""));
  return Number.isFinite(value) ? value : null;
}

function bigrams(value: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < value.length - 1; i += 1) out.push(value.slice(i, i + 2));
  return out;
}

function dice(left: string, right: string): number {
  if (left === right) return 1;
  if (left.length < 2 || right.length < 2) return 0;
  const a = bigrams(left);
  const b = bigrams(right);
  const counts = new Map<string, number>();
  for (const gram of a) counts.set(gram, (counts.get(gram) ?? 0) + 1);
  let hits = 0;
  for (const gram of b) {
    const remaining = counts.get(gram) ?? 0;
    if (remaining > 0) {
      hits += 1;
      counts.set(gram, remaining - 1);
    }
  }
  return (2 * hits) / (a.length + b.length);
}

type ChapterRow = {
  id: string;
  classSubjectId: string;
  level: number;
  className: string;
  code: string;
  order: number;
  title: string;
  questionCount: number;
  lessonCount: number;
  bookChapterCount: number;
};

function displayTitle(row: { title: string; titleBn: string | null }) {
  return (row.titleBn?.trim() || row.title).trim();
}

async function main() {
  console.log(
    `${apply ? "APPLY" : "DRY RUN"} · classes ${MIN_LEVEL}–${MAX_LEVEL} · similarity ≥ ${MIN_SIMILARITY}`,
  );

  const chapters = await db.chapter.findMany({
    where: { classSubject: { class: { level: { gte: MIN_LEVEL, lte: MAX_LEVEL } } } },
    select: {
      id: true,
      title: true,
      titleBn: true,
      order: true,
      classSubjectId: true,
      classSubject: {
        select: {
          class: { select: { level: true, name: true } },
          subject: { select: { code: true } },
        },
      },
      _count: { select: { questions: true, lessons: true, bookChapters: true } },
    },
  });

  const rows: ChapterRow[] = chapters.map((row) => ({
    id: row.id,
    classSubjectId: row.classSubjectId,
    level: row.classSubject.class.level,
    className: row.classSubject.class.name,
    code: row.classSubject.subject.code,
    order: row.order,
    title: displayTitle(row),
    questionCount: row._count.questions,
    lessonCount: row._count.lessons,
    bookChapterCount: row._count.bookChapters,
  }));

  const byClassSubject = new Map<string, ChapterRow[]>();
  for (const row of rows) {
    const bucket = byClassSubject.get(row.classSubjectId) ?? [];
    bucket.push(row);
    byClassSubject.set(row.classSubjectId, bucket);
  }

  type Pair = { prefixed: ChapterRow; plain: ChapterRow; reason: "exact" | "near"; score: number };
  const pairs: Pair[] = [];
  const unmatched: ChapterRow[] = [];

  for (const bucket of byClassSubject.values()) {
    const prefixed = bucket.filter((row) => PREFIX.test(row.title));
    const plain = bucket.filter((row) => !PREFIX.test(row.title));
    const exactIndex = new Map<string, ChapterRow>();
    for (const row of plain) exactIndex.set(normalize(row.title), row);

    for (const row of prefixed) {
      const exact = exactIndex.get(normalize(row.title));
      if (exact) {
        pairs.push({ prefixed: row, plain: exact, reason: "exact", score: 1 });
        continue;
      }
      const number = prefixNumber(row.title);
      const sameNumber = number === null ? undefined : plain.find((p) => p.order === number);
      if (sameNumber) {
        const score = dice(normalize(row.title), normalize(sameNumber.title));
        if (score >= MIN_SIMILARITY) {
          pairs.push({ prefixed: row, plain: sameNumber, reason: "near", score });
          continue;
        }
      }
      unmatched.push(row);
    }
  }

  pairs.sort(
    (a, b) =>
      a.prefixed.level - b.prefixed.level ||
      a.prefixed.code.localeCompare(b.prefixed.code) ||
      a.prefixed.order - b.prefixed.order,
  );

  console.log(`\nChapters: ${rows.length} · prefixed pairs: ${pairs.length} · unmerged prefixed: ${unmatched.length}`);
  let totalQuestions = 0;
  let totalLessons = 0;
  let totalBookLinks = 0;
  for (const pair of pairs) {
    totalQuestions += pair.prefixed.questionCount;
    totalLessons += pair.prefixed.lessonCount;
    totalBookLinks += pair.prefixed.bookChapterCount;
    console.log(
      `${pair.prefixed.level} ${pair.prefixed.code} #${pair.prefixed.order} ` +
        `(${pair.prefixed.questionCount}q → "${pair.plain.title}") ` +
        `[${pair.reason}${pair.reason === "near" ? ` ${pair.score.toFixed(2)}` : ""}]`,
    );
  }
  console.log(
    `\nMoves: ${totalQuestions} question(s), ${totalLessons} lesson(s), ${totalBookLinks} book link(s)`,
  );

  if (unmatched.length) {
    console.log("\nLeft as separate chapters:");
    const grouped = new Map<string, ChapterRow[]>();
    for (const row of unmatched) {
      const key = `${row.level} ${row.code}`;
      const bucket = grouped.get(key) ?? [];
      bucket.push(row);
      grouped.set(key, bucket);
    }
    for (const [key, bucket] of grouped) {
      console.log(`  ${key}: ${bucket.length}`);
      for (const row of bucket) console.log(`    #${row.order} ${row.title} (${row.questionCount}q)`);
    }
  }

  if (!apply) {
    console.log("\nDry run: pass --apply to merge.");
    return;
  }

  let merged = 0;
  let movedQuestions = 0;
  for (const pair of pairs) {
    const { prefixed, plain } = pair;
    await db.$transaction(async (tx) => {
      const moved = await tx.question.updateMany({
        where: { chapterId: prefixed.id },
        data: { chapterId: plain.id },
      });
      movedQuestions += moved.count;
      await tx.lesson.updateMany({
        where: { chapterId: prefixed.id },
        data: { chapterId: plain.id },
      });
      await tx.bookChapter.updateMany({
        where: { chapterId: prefixed.id },
        data: { chapterId: plain.id },
      });
      await tx.$executeRaw`
        UPDATE "paper_items"
        SET "snapshot" = jsonb_set("snapshot", '{chapterId}', to_jsonb(${plain.id}::text))
        WHERE "snapshot"->>'chapterId' = ${prefixed.id}
      `;
      await tx.chapter.delete({ where: { id: prefixed.id } });
    });
    merged += 1;
    if (merged % 25 === 0 || merged === pairs.length) {
      console.log(`  merged ${merged}/${pairs.length} (${movedQuestions} questions moved)`);
    }
  }
  console.log(`\nDone: ${merged} chapter(s) merged, ${movedQuestions} question(s) moved.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
