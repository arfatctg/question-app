/**
 * Imports the Class 3 Bangla question dump into the master Primary bank as
 * GROUP sections, one section type per source question type.
 *
 * Usage:
 *   npx tsx scripts/import-class3-bangla.ts <path-to-json> [--dry-run]
 */

import { existsSync, readFileSync } from "node:fs";
import { Prisma, PrismaClient, type PrimarySectionShape } from "@prisma/client";
import {
  buildSearchText,
  normalizeForCompare,
  parseQuestionPayload,
  stripHtml,
} from "../src/lib/questions";
import { buildFingerprint } from "../src/lib/question-fingerprint";
import { sectionMarks, type GroupItem } from "../src/lib/group-kinds";
import { clampItemMarks } from "../src/lib/paper-utils";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = new PrismaClient();

const CLASS_LEVEL = 3;
const SUBJECT_CODE = "bangla";
const BATCH_SIZE = 100;

type SourceOption = { text: string; isCorrect: boolean };

type SourceItem = {
  id: string;
  chapterId: string | null;
  questionText: string | null;
  answerText: string | null;
  options: SourceOption[] | null;
  questionType: string;
  marks: number | null;
};

type SectionDef = {
  id: string;
  key: string;
  label: string;
  labelBn: string;
  instruction: string;
  instructionBn: string;
  shape: PrimarySectionShape;
  perItemMarks: number;
  defaultChoose: number;
  order: number;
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

/** Types this import adds; existing types keep their seeded definitions. */
const NEW_TYPES: SectionDef[] = [
  {
    id: "pst_opposite_word",
    key: "opposite_word",
    label: "Opposite words",
    labelBn: "বিপরীত শব্দ",
    instruction: "Write the opposite of the following words:",
    instructionBn: "নিচের শব্দগুলোর বিপরীত শব্দ লেখ:",
    shape: "PAIR",
    perItemMarks: 1,
    defaultChoose: 10,
    order: 150,
  },
  {
    id: "pst_gender_change",
    key: "gender_change",
    label: "Gender change",
    labelBn: "লিঙ্গ পরিবর্তন",
    instruction: "Change the gender of the following words:",
    instructionBn: "নিচের শব্দগুলোর লিঙ্গ পরিবর্তন কর:",
    shape: "PAIR",
    perItemMarks: 1,
    defaultChoose: 10,
    order: 160,
  },
  {
    id: "pst_paragraph",
    key: "paragraph",
    label: "Paragraph",
    labelBn: "অনুচ্ছেদ",
    instruction: "Write a paragraph about the following topic:",
    instructionBn: "নিচের বিষয়ে একটি অনুচ্ছেদ লেখ:",
    shape: "TOPIC",
    perItemMarks: 5,
    defaultChoose: 1,
    order: 170,
  },
  {
    id: "pst_short_written",
    key: "short_written",
    label: "Short written questions",
    labelBn: "ছোট লিখিত/সংক্ষিপ্ত প্রশ্ন",
    instruction: "Answer the following questions:",
    instructionBn: "নিচের প্রশ্নগুলোর উত্তর লেখ:",
    shape: "PAIR",
    perItemMarks: 2,
    defaultChoose: 5,
    order: 180,
  },
  {
    id: "pst_long_written",
    key: "long_written",
    label: "Long written questions",
    labelBn: "বড় লিখিত/রচনামূলক প্রশ্ন",
    instruction: "Answer the following questions:",
    instructionBn: "নিচের প্রশ্নগুলোর উত্তর লেখ:",
    shape: "TOPIC",
    perItemMarks: 5,
    defaultChoose: 1,
    order: 190,
  },
];

const shapeToGroup = {
  PAIR: "pair",
  TOPIC: "topic",
  MCQ: "mcq",
  MCQ_STIMULUS: "mcq",
  MATCHING: "matching",
  TABLE: "table",
  // Primary section payloads have no `parts` or gap-fill shape; these imports
  // never use them.
  PARTS: "topic",
  GAP_FILL: "topic",
  TABLE_COMPLETION: "topic",
} as const;

/** Underlined LaTeX marks and the little choice tables become plain HTML/text. */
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

function toGroupItem(source: SourceItem): GroupItem | null {
  const prompt = cleanPrompt(source.questionText ?? "");
  if (!stripHtml(prompt)) return null;

  if (source.questionType === "বহুনির্বাচনি প্রশ্ন") {
    const options = (source.options ?? []).map((option) => richText(option.text));
    if (options.length < 2) return null;
    const correct = (source.options ?? []).findIndex((option) => option.isCorrect);
    const correctIndex =
      correct >= 0 && correct < options.length ? correct : 0;
    return {
      prompt,
      answer: options[correctIndex],
      options,
      correctIndex,
    };
  }

  const answer = richText(source.answerText ?? "");
  if (!stripHtml(answer)) return null;
  return { prompt, answer };
}

function chunk<T>(values: T[], size: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

async function main() {
  const jsonPath = process.argv[2];
  const dryRun = process.argv.includes("--dry-run");
  if (!jsonPath || !existsSync(jsonPath)) {
    throw new Error("Pass the path to bangla_questions.json.");
  }

  const parsed = JSON.parse(readFileSync(jsonPath, "utf8")) as {
    items?: SourceItem[];
    questions?: SourceItem[];
  };
  const source = parsed.items ?? parsed.questions ?? [];

  const classroom = await db.class.findFirst({
    where: { level: CLASS_LEVEL, isActive: true },
    select: { id: true, name: true },
  });
  const subject = await db.subject.findFirst({
    where: { code: SUBJECT_CODE },
    select: { id: true, name: true },
  });
  if (!classroom || !subject) throw new Error("Class 3 / Bangla not found.");
  const link = await db.classSubject.findUnique({
    where: {
      classId_subjectId: { classId: classroom.id, subjectId: subject.id },
    },
    select: { id: true },
  });
  if (!link) throw new Error("Class 3 Bangla class-subject link not found.");
  const admin = await db.user.findFirst({
    where: { isPlatformAdmin: true },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!admin) throw new Error("No platform admin found.");

  console.log(
    `source items: ${source.length} | class ${classroom.id} | subject ${subject.id}`,
  );

  if (!dryRun) {
    for (const def of NEW_TYPES) {
      const type = await db.primarySectionType.upsert({
        where: { key: def.key },
        create: {
          id: def.id,
          key: def.key,
          label: def.label,
          labelBn: def.labelBn,
          instruction: def.instruction,
          instructionBn: def.instructionBn,
          shape: def.shape,
          perItemMarks: def.perItemMarks,
          defaultChoose: def.defaultChoose,
          order: def.order,
          isActive: true,
        },
        update: {},
      });
      await db.primarySectionTypeTarget.upsert({
        where: {
          sectionTypeId_classId_subjectId: {
            sectionTypeId: type.id,
            classId: classroom.id,
            subjectId: subject.id,
          },
        },
        create: {
          sectionTypeId: type.id,
          classId: classroom.id,
          subjectId: subject.id,
        },
        update: {},
      });
    }
  }

  const sectionTypes = await db.primarySectionType.findMany({
    where: { key: { in: Object.values(SOURCE_TYPES) } },
    select: {
      id: true,
      key: true,
      label: true,
      labelBn: true,
      instruction: true,
      instructionBn: true,
      shape: true,
      perItemMarks: true,
      defaultChoose: true,
    },
  });
  const byKey = new Map(sectionTypes.map((type) => [type.key, type]));

  const existingRows = await db.question.findMany({
    where: {
      type: "GROUP",
      institutionId: null,
      classId: classroom.id,
      subjectId: subject.id,
      deletedAt: null,
    },
    select: { groupKind: true, payload: true },
  });
  const seen = new Map<string, Set<string>>();
  for (const row of existingRows) {
    const payload = row.payload as { items?: GroupItem[] };
    if (!row.groupKind || !Array.isArray(payload.items)) continue;
    const keys = seen.get(row.groupKind) ?? new Set<string>();
    for (const item of payload.items) keys.add(itemKey(item));
    seen.set(row.groupKind, keys);
  }

  const byKind = new Map<string, GroupItem[]>();
  const skippedByKind = new Map<string, number>();
  let unknownTypes = 0;

  for (const entry of source) {
    const key = SOURCE_TYPES[entry.questionType];
    if (!key) {
      unknownTypes += 1;
      continue;
    }
    const item = toGroupItem(entry);
    if (!item) {
      skippedByKind.set(key, (skippedByKind.get(key) ?? 0) + 1);
      continue;
    }
    const keys = seen.get(key) ?? new Set<string>();
    const key2 = itemKey(item);
    if (keys.has(key2)) {
      skippedByKind.set(key, (skippedByKind.get(key) ?? 0) + 1);
      continue;
    }
    keys.add(key2);
    seen.set(key, keys);
    const items = byKind.get(key) ?? [];
    items.push(item);
    byKind.set(key, items);
  }

  console.log(
    `unknown source types: ${unknownTypes} | kinds with items: ${byKind.size}`,
  );

  let createdRows = 0;
  let createdItems = 0;

  for (const [key, items] of byKind) {
    const type = byKey.get(key);
    if (!type) {
      console.log(`${key}: section type missing, skipped ${items.length} items`);
      continue;
    }
    const chunks = chunk(items, BATCH_SIZE);
    let rows = 0;
    for (const entries of chunks) {
      const payload = parseQuestionPayload({
        groupKind: type.key,
        items: entries,
        perItemMarks: type.perItemMarks,
        choose: null,
        shape: shapeToGroup[type.shape],
        label: type.label,
        labelBn: type.labelBn,
        defaultInstruction: type.instruction,
        defaultInstructionBn: type.instructionBn,
      });
      if (!payload || !("groupKind" in payload)) continue;
      const marks = clampItemMarks(sectionMarks(payload));
      const fingerprint = buildFingerprint("GROUP", payload);
      const searchText = buildSearchText("GROUP", payload);

      if (!dryRun) {
        await db.question.create({
          data: {
            institutionId: null,
            classId: classroom.id,
            subjectId: subject.id,
            classSubjectId: link.id,
            type: "GROUP",
            status: "PUBLISHED",
            language: "BN",
            marks,
            payload: payload as unknown as Prisma.InputJsonValue,
            groupKind: payload.groupKind,
            searchText,
            fingerprint,
            source: "Class 3 Bangla bank",
            createdById: admin.id,
            unlisted: false,
          },
        });
      }
      rows += 1;
      createdItems += payload.items.length;
    }
    createdRows += rows;
    console.log(
      `${key}: +${items.length} items in ${rows} row(s), skipped ${
        skippedByKind.get(key) ?? 0
      }`,
    );
  }

  console.log(
    `${dryRun ? "would create" : "created"} ${createdRows} rows, ${createdItems} items`,
  );

  const counts = await db.question.groupBy({
    by: ["groupKind"],
    where: {
      type: "GROUP",
      institutionId: null,
      classId: classroom.id,
      subjectId: subject.id,
      deletedAt: null,
    },
    _count: { _all: true },
  });
  console.log("live rows by kind:", JSON.stringify(counts));
}

main()
  .catch((error) => {
    console.error("ERR", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
