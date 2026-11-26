/**
 * Adds the Class 3 Bangla chapters and tags every item of the imported Class 3
 * Bangla bank with the chapter it came from.
 *
 * Usage:
 *   npx tsx scripts/link-class3-bangla-chapters.ts <bangla_questions.json> <bangla_chapters.json> [--dry-run]
 */

import { existsSync, readFileSync } from "node:fs";
import { Prisma, PrismaClient } from "@prisma/client";
import { normalizeForCompare, stripHtml } from "../src/lib/questions";
import type { GroupItem } from "../src/lib/group-kinds";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = new PrismaClient();

const CLASS_LEVEL = 3;
const SUBJECT_CODE = "bangla";
const SOURCE_NAME = "Class 3 Bangla bank";

/** The source chapter names that differ from the chapter rows already in the app. */
const CHAPTER_ALIASES: Record<string, string> = {
  "ময়লার বাক্স": "ময়লার বাক্সো",
};

/** Source question type names and the section type each one lands in. */
const SOURCE_TYPES: Record<string, string> = {
  "শব্দার্থ": "word_meaning",
  "বাক্য গঠন": "sentence_making",
  "যুক্তবর্ণ": "conjunct",
  "শূন্যস্থান পূরণ": "fill_blank",
  "মিলকরণ": "matching",
  "বিরাম চিহ্ন": "punctuation",
  "ফরম পূরণ": "form_fill",
  "কবিতা": "poem",
  "বহুনির্বাচনি প্রশ্ন": "mcq",
  "বিপরীত শব্দ": "opposite_word",
  "লিঙ্গ পরিবর্তন": "gender_change",
  "অনুচ্ছেদ": "paragraph",
  "ছোট লিখিত/সংক্ষিপ্ত প্রশ্ন": "short_written",
  "বড় লিখিত/রচনামূলক প্রশ্ন": "long_written",
};

type SourceOption = { text: string; isCorrect: boolean };

type SourceItem = {
  id: string;
  chapterId: string | null;
  questionText: string | null;
  answerText: string | null;
  options: SourceOption[] | null;
  questionType: string;
};

type SourceChapter = { id: string; name: string };

function convertLatex(text: string) {
  const arrayToLines = (body: string) =>
    body
      .split(/\\\\/)
      .map((row) =>
        row
          .split("&")
          .map((cell) =>
            cell
              .replace(/\\hline/g, "")
              .replace(/\\text\{([^}]*)\}/g, "$1")
              .replace(/\\checkmark/g, "✓")
              .trim(),
          ),
      )
      .filter((cells) => cells.some((cell) => cell.length > 0))
      .map((cells) => {
        const pairs: string[] = [];
        for (let index = 0; index < cells.length; index += 2) {
          const mark = cells[index] === "✓" ? "☑" : "☐";
          const label = cells[index + 1];
          if (label) pairs.push(`${mark} ${label}`);
        }
        return pairs.join("    ");
      })
      .filter(Boolean)
      .join("\n");

  return text
    .replace(
      /\$\\underline\{\\text\{([^}]*)\}\}\$/g,
      (_match, inner: string) => `<u>${inner}</u>`,
    )
    .replace(
      /\$\\begin\{array\}\{[^}]*\}([\s\S]*?)\\end\{array\}\$/g,
      (_match, body: string) => arrayToLines(body),
    )
    .replace(/\$([^$]+)\$/g, (_match, inner: string) =>
      inner.replace(/\\[a-zA-Z]+/g, "").trim(),
    );
}

function richText(value: string) {
  const cleaned = convertLatex(value.replace(/\r\n/g, "\n").trim());
  return cleaned.replace(/\n/g, "<br>");
}

function cleanPrompt(value: string) {
  return richText(value.replace(/^\.\s*/, ""));
}

function itemKey(item: GroupItem) {
  const options = item.options?.map((option) => normalizeForCompare(option)) ?? [];
  return [
    normalizeForCompare(item.prompt),
    options.length ? options.join("|") : normalizeForCompare(item.answer ?? ""),
  ].join("|");
}

function sourceItem(entry: SourceItem): GroupItem | null {
  const prompt = cleanPrompt(entry.questionText ?? "");
  if (!stripHtml(prompt)) return null;

  if (entry.questionType === "বহুনির্বাচনি প্রশ্ন") {
    const options = (entry.options ?? []).map((option) => richText(option.text));
    if (options.length < 2) return null;
    const correct = (entry.options ?? []).findIndex((option) => option.isCorrect);
    const correctIndex =
      correct >= 0 && correct < options.length ? correct : 0;
    return {
      prompt,
      answer: options[correctIndex],
      options,
      correctIndex,
    };
  }

  const answer = richText(entry.answerText ?? "");
  if (!stripHtml(answer)) return null;
  return { prompt, answer };
}

function titleKey(value: string) {
  return value.replace(/[^ঀ-৿]/g, "");
}

async function main() {
  const questionsPath = process.argv[2];
  const chaptersPath = process.argv[3];
  const dryRun = process.argv.includes("--dry-run");
  if (!questionsPath || !existsSync(questionsPath)) {
    throw new Error("Pass the path to bangla_questions.json.");
  }
  if (!chaptersPath || !existsSync(chaptersPath)) {
    throw new Error("Pass the path to bangla_chapters.json.");
  }

  const questions = JSON.parse(readFileSync(questionsPath, "utf8")) as {
    items?: SourceItem[];
    questions?: SourceItem[];
  };
  const source = questions.items ?? questions.questions ?? [];

  const chapterFile = JSON.parse(readFileSync(chaptersPath, "utf8")) as
    | SourceChapter[]
    | { chapters?: SourceChapter[]; items?: SourceChapter[] };
  const sourceChapters = Array.isArray(chapterFile)
    ? chapterFile
    : chapterFile.chapters ?? chapterFile.items ?? [];

  const classroom = await db.class.findFirst({
    where: { level: CLASS_LEVEL, isActive: true },
    select: { id: true },
  });
  const subject = await db.subject.findFirst({
    where: { code: SUBJECT_CODE },
    select: { id: true },
  });
  if (!classroom || !subject) throw new Error("Class 3 / Bangla not found.");
  const link = await db.classSubject.findUnique({
    where: {
      classId_subjectId: { classId: classroom.id, subjectId: subject.id },
    },
    select: { id: true },
  });
  if (!link) throw new Error("Class 3 Bangla class-subject link not found.");

  const existingChapters = await db.chapter.findMany({
    where: { classSubjectId: link.id },
    orderBy: { order: "asc" },
    select: { id: true, title: true, titleBn: true, order: true },
  });
  const byTitle = new Map(
    existingChapters.map((chapter) => [
      titleKey(chapter.titleBn || chapter.title),
      chapter,
    ]),
  );
  let nextOrder =
    existingChapters.reduce((max, chapter) => Math.max(max, chapter.order), 0) + 1;

  const chapterBySourceId = new Map<string, string>();
  let createdChapters = 0;
  for (const entry of sourceChapters) {
    const wanted = CHAPTER_ALIASES[entry.name] ?? entry.name;
    const found = byTitle.get(titleKey(entry.name)) ?? byTitle.get(titleKey(wanted));
    if (found) {
      chapterBySourceId.set(entry.id, found.id);
      continue;
    }
    if (dryRun) {
      console.log(`would create chapter "${entry.name}" at order ${nextOrder}`);
      nextOrder += 1;
      createdChapters += 1;
      continue;
    }
    const created = await db.chapter.create({
      data: {
        classSubjectId: link.id,
        title: entry.name,
        titleBn: entry.name,
        order: nextOrder,
      },
      select: { id: true },
    });
    chapterBySourceId.set(entry.id, created.id);
    console.log(`created chapter "${entry.name}" at order ${nextOrder}`);
    nextOrder += 1;
    createdChapters += 1;
  }
  console.log(
    `${dryRun ? "would add" : "added"} ${createdChapters} chapter(s); ${
      sourceChapters.length - createdChapters
    } already present`,
  );

  // The imported row holds one copy of each item, from the first chapter that
  // offered it, so the first occurrence in the source decides its chapter.
  const chapterByItem = new Map<string, string>();
  let skippedSource = 0;
  for (const entry of source) {
    const kind = SOURCE_TYPES[entry.questionType];
    if (!kind || !entry.chapterId) {
      skippedSource += 1;
      continue;
    }
    const item = sourceItem(entry);
    if (!item) {
      skippedSource += 1;
      continue;
    }
    const key = `${kind}|${itemKey(item)}`;
    if (!chapterByItem.has(key)) chapterByItem.set(key, entry.chapterId);
  }
  console.log(
    `source items: ${source.length} | keyed: ${chapterByItem.size} | skipped: ${skippedSource}`,
  );

  const rows = await db.question.findMany({
    where: {
      type: "GROUP",
      institutionId: null,
      classId: classroom.id,
      subjectId: subject.id,
      deletedAt: null,
      groupKind: { in: Object.values(SOURCE_TYPES) },
    },
    orderBy: { updatedAt: "asc" },
    select: { id: true, groupKind: true, payload: true, source: true },
  });
  const importRows = rows.filter((row) => row.source === SOURCE_NAME);
  console.log(
    `rows: ${rows.length} | from "${SOURCE_NAME}": ${importRows.length}`,
  );

  let changedRows = 0;
  let tagged = 0;
  let unmatched = 0;
  const byKind = new Map<string, { items: number; tagged: number }>();

  for (const row of importRows) {
    if (!row.groupKind) continue;
    const payload = row.payload as { items?: GroupItem[] };
    if (!Array.isArray(payload.items)) continue;

    let changed = false;
    let rowTagged = 0;
    const items = payload.items.map((item) => {
      const sourceChapter = chapterByItem.get(
        `${row.groupKind}|${itemKey(item)}`,
      );
      const chapterId = sourceChapter
        ? chapterBySourceId.get(sourceChapter)
        : undefined;
      if (!chapterId) {
        unmatched += 1;
        return item;
      }
      rowTagged += 1;
      if (item.chapterId === chapterId) return item;
      changed = true;
      return { ...item, chapterId };
    });

    const stat = byKind.get(row.groupKind) ?? { items: 0, tagged: 0 };
    stat.items += items.length;
    stat.tagged += rowTagged;
    byKind.set(row.groupKind, stat);
    tagged += rowTagged;

    if (changed) {
      changedRows += 1;
      if (!dryRun) {
        await db.question.update({
          where: { id: row.id },
          data: {
            payload: { ...payload, items } as unknown as Prisma.InputJsonValue,
          },
        });
      }
    }
  }

  for (const [kind, stat] of byKind) {
    console.log(`${kind}: ${stat.tagged}/${stat.items} items tagged`);
  }
  console.log(
    `${dryRun ? "would tag" : "tagged"} ${tagged} items in ${
      dryRun ? "these" : `${changedRows}`
    } rows (${changedRows} changed) | unmatched: ${unmatched}`,
  );
}

main()
  .catch((error) => {
    console.error("ERR", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
