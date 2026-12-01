/**
 * Imports fetched medhabi subject files into the global question bank.
 *
 * Dry run by default:
 *   npx tsx scripts/import-medhabi.ts --levels 6-10
 * Apply:
 *   npx tsx scripts/import-medhabi.ts --levels 6-10 --apply
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Prisma, PrismaClient, type QuestionType } from "@prisma/client";
import {
  convertMedhabiQuestion,
  mapSourceType,
  type ConversionSkipReason,
  type MedhabiChapter,
  type MedhabiQuestion,
} from "../src/lib/imports/medhabi";
import { buildFingerprint } from "../src/lib/question-fingerprint";
import {
  buildSearchText,
  normalizeForCompare,
  parseQuestionPayload,
} from "../src/lib/questions";
import {
  curriculumOwnerClassId,
  resolveClassSubjectForWrite,
} from "../src/lib/taxonomy-alias";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = new PrismaClient();
const args = process.argv.slice(2);

function flag(name: string) {
  return args.includes(`--${name}`);
}

function option(name: string, fallback: string) {
  const index = args.indexOf(`--${name}`);
  const value = index >= 0 ? args[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
}

function parseLevels(value: string): Set<number> {
  const levels = new Set<number>();
  for (const piece of value.split(",")) {
    const range = piece.split("-").map((part) => Number(part.trim()));
    if (range.length === 2 && range[0] && range[1]) {
      for (let level = range[0]; level <= range[1]; level += 1) levels.add(level);
    } else if (range[0]) {
      levels.add(range[0]);
    }
  }
  return levels;
}

const apply = flag("apply");
const includeImageQuestions = flag("include-image-questions");
const includeOtherTypes = flag("include-other-types");
const strictTypes = flag("strict-types");
const backfillTypes = flag("backfill-types");
const levels = parseLevels(option("levels", "6-10"));
const subjectFilter = option("subject", "");
const limit = Number(option("limit", "0")) || 0;
const dir = option("dir", "D:\\Claude_Code\\Fetch_question\\medhabi");
const mapPath = option("map", "scripts/medhabi-subjects.json");
const reportPath = option(
  "report",
  "D:\\Claude_Code\\Fetch_question\\medhabi-import-report.json",
);
const BATCH = 500;

/**
 * Written-answer types that become one-part CQ. Grammar drills, fill-in-the-
 * blanks, matching and true/false are not CQ; they need --include-other-types.
 */
function typeKey(label: string) {
  return label
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

const WRITTEN_RESPONSE_TYPES = new Set(
  [
    "ছোট লিখিত/সংক্ষিপ্ত প্রশ্ন",
    "বড় লিখিত/রচনামূলক প্রশ্ন",
    "জ্ঞানমূলক প্রশ্ন",
    "অনুধাবনমূলক প্রশ্ন",
    "সারাংশ",
    "ভাবসম্প্রসারণ",
    "পত্র লিখন",
    "রচনা",
    "Answering Questions (Poems)",
    "Seen Passage",
    "Unseen Passage",
    "Information Transfer",
    "Completing Stories",
    "Summary",
    "Paragraph",
    "Letter",
    "Composition",
    "Dialogue",
    // Medhabi labels that differ from the list above only by wording.
    "চিঠিপত্র",
    "সারাংশ ও সারমর্ম",
    "ভাব-সম্প্রসারণ",
    "অনুচ্ছেদ",
    "প্রবন্ধ রচনা",
    "অনুবাদ",
    "প্রতিবেদন",
    "আর্থিক বিবরণী",
    "Writing Dialogue",
    "Completing a Story",
    "Answering Questions (Stories)",
  ].map(typeKey),
);

function isWrittenResponseType(label: string) {
  return WRITTEN_RESPONSE_TYPES.has(typeKey(label));
}

type SubjectEntry = {
  subjectId: string;
  levels: number[];
  subject: string;
  nameBn: string;
  appSubject: string | null;
  questionCount?: number;
  chapterCount?: number;
};

type SubjectFile = {
  subjectId: string;
  levels: number[];
  subject: string;
  nameBn: string;
  total: number;
  fetched: number;
  unique: number;
  chapters: MedhabiChapter[];
  questionTypes: { type: string; count: number; marks: number; shape: string }[];
  items: MedhabiQuestion[];
};

type SubjectReport = {
  level: number;
  file: string;
  subject: string;
  nameBn: string;
  sourceSubjectId: string;
  appSubject: string;
  appSubjectId: string | null;
  classSubjectId: string | null;
  curriculumClassId: string | null;
  mode: "apply" | "dry-run";
  total: number;
  created: number;
  duplicates: number;
  skipped: Record<ConversionSkipReason, number>;
  malformedPayloads: number;
  fallbackTypes: Record<string, number>;
  excludedTypes: Record<string, number>;
  orderInsensitiveCollisions: number;
  chaptersMatched: number;
  chaptersCreated: string[];
  chaptersRenamed: string[];
  createdIds: string[];
  backfilled?: number;
  alreadyLabelled?: number;
  unmatched?: number;
  note?: string;
  error?: string;
};

const skippedShape: Record<ConversionSkipReason, number> = {
  image: 0,
  malformed: 0,
  empty: 0,
  "unsupported-type": 0,
};

function readMap(): SubjectEntry[] {
  if (!existsSync(mapPath)) throw new Error(`Subject map not found: ${mapPath}`);
  const parsed = JSON.parse(readFileSync(mapPath, "utf8")) as
    | SubjectEntry[]
    | { subjects: SubjectEntry[] };
  return Array.isArray(parsed) ? parsed : parsed.subjects;
}

function fileFor(entry: SubjectEntry) {
  const folder =
    entry.levels.length === 1
      ? `level-${entry.levels[0]}`
      : `level-${entry.levels.join("-")}`;
  return join(dir, folder, `${entry.subjectId}.json`);
}

function chapterTitle(chapter: MedhabiChapter) {
  return chapter.name.trim();
}

// Medhabi labels sections ("গদ্য ১ - অতিথির স্মৃতি") while older rows may hold
// just the work's name ("অতিথির স্মৃতি"); the loose key lets them meet.
const SECTION_PREFIX =
  /^(?:গদ্য|কবিতা|পাঠ|গল্প|নাটক|প্রবন্ধ|উপন্যাস|অনুচ্ছেদ|Chapter)\s*[0-9০-৯]*\s*/;

function looseChapterKey(title: string) {
  return normalizeForCompare(title).replace(SECTION_PREFIX, "").trim();
}

function isUniqueViolation(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

async function nextChapterOrder(classSubjectId: string, current: number) {
  const last = await db.chapter.findFirst({
    where: { classSubjectId },
    orderBy: { order: "desc" },
    select: { order: true },
  });
  return Math.max(current, last?.order ?? 0);
}

async function createChapter(
  classSubjectId: string,
  title: string,
  startOrder: number,
) {
  let order = startOrder;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    order = (await nextChapterOrder(classSubjectId, order)) + 1;
    try {
      const created = await db.chapter.create({
        data: { classSubjectId, title, titleBn: title, order },
        select: { id: true, order: true },
      });
      return created;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new Error(`Could not assign a chapter order for ${title}`);
}

async function main() {
  const entries = readMap();
  const chapterCache = new Map<string, Map<string, string>>();
  const claimedChapters = new Map<string, Set<string>>();
  const fingerprintCache = new Map<string, Set<string>>();
  const seenInBatch = new Map<string, Set<string>>();
  const processedFiles = new Map<string, Set<string>>();
  const reports: SubjectReport[] = [];

  const admin = await db.user.findFirst({
    where: { isPlatformAdmin: true },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!admin) throw new Error("No platform admin user found for createdById");

  const selected = entries.filter((entry) => {
    if (!entry.appSubject) return false;
    if (
      subjectFilter &&
      entry.subject !== subjectFilter &&
      entry.subjectId !== subjectFilter
    ) {
      return false;
    }
    return entry.levels.some((level) => levels.has(level));
  });

  const skippedNoSubject = entries.filter(
    (entry) => !entry.appSubject && entry.levels.some((level) => levels.has(level)),
  );

  if (strictTypes) {
    const unknown: { file: string; type: string; id: string }[] = [];
    for (const entry of selected) {
      for (const level of entry.levels.filter((value) => levels.has(value))) {
        const path = fileFor(entry);
        if (!existsSync(path)) continue;
        const file = JSON.parse(readFileSync(path, "utf8")) as SubjectFile;
        const shapes = new Map(
          file.questionTypes.map((type) => [type.type, type.shape]),
        );
        for (const item of file.items) {
          const hasOptions = (item.options?.length ?? 0) >= 2;
          if (
            !mapSourceType(
              item.questionType ?? "",
              shapes.get(item.questionType),
              hasOptions,
              true,
            )
          ) {
            unknown.push({ file: path, type: item.questionType, id: item.id });
          }
        }
      }
    }
    if (unknown.length > 0) {
      console.log(`Strict types: ${unknown.length} unknown type label(s).`);
      for (const row of unknown.slice(0, 20)) {
        console.log(`  ${row.file} · ${row.id} · ${row.type}`);
      }
      process.exitCode = 1;
      return;
    }
  }

  console.log(
    `${apply ? "APPLY" : "DRY RUN"} · levels ${[...levels].join(", ")} · ${selected.length} subject file(s)`,
  );
  if (skippedNoSubject.length > 0) {
    console.log(
      `Skipping ${skippedNoSubject.length} source subject(s) with no app subject:`,
    );
    for (const entry of skippedNoSubject) {
      console.log(`  ${entry.subjectId} · ${entry.nameBn} (levels ${entry.levels.join(",")})`);
    }
  }

  for (const entry of selected) {
    const appSubject = entry.appSubject;
    if (!appSubject) continue;
    const subject = await db.subject.findUnique({
      where: { code: appSubject },
      select: { id: true, code: true },
    });

    for (const level of entry.levels.filter((value) => levels.has(value))) {
      const path = fileFor(entry);
      const report: SubjectReport = {
        level,
        file: path,
        subject: entry.subject,
        nameBn: entry.nameBn,
        sourceSubjectId: entry.subjectId,
        appSubject,
        appSubjectId: subject?.id ?? null,
        classSubjectId: null,
        curriculumClassId: null,
        mode: apply ? "apply" : "dry-run",
        total: 0,
        created: 0,
        duplicates: 0,
        skipped: { ...skippedShape },
        malformedPayloads: 0,
        fallbackTypes: {},
        excludedTypes: {},
        orderInsensitiveCollisions: 0,
        chaptersMatched: 0,
        chaptersCreated: [],
        chaptersRenamed: [],
        createdIds: [],
      };
      reports.push(report);

      if (!existsSync(path)) {
        report.error = "file not fetched yet";
        console.log(`  class ${level} · ${entry.subject}: missing ${path}`);
        continue;
      }
      if (!subject) {
        report.error = `app subject ${appSubject} not seeded`;
        console.log(`  class ${level} · ${entry.subject}: subject ${appSubject} not found`);
        continue;
      }

      const classRow = await db.class.findUnique({
        where: { level },
        select: { id: true, curriculumClassId: true },
      });
      if (!classRow) {
        report.error = `class level ${level} not found`;
        continue;
      }

      // Reads resolve an aliased class to its curriculum owner's link, so the
      // import has to land on the same link or nothing would be visible.
      const ownerId = await curriculumOwnerClassId(classRow.id);
      const ownerLink = await db.classSubject.findUnique({
        where: { classId_subjectId: { classId: ownerId, subjectId: subject.id } },
        select: { id: true },
      });
      let linkId: string | null = ownerLink?.id ?? null;
      if (linkId) {
        const resolved = await resolveClassSubjectForWrite(classRow.id, linkId);
        if (resolved.ok) {
          linkId = resolved.link.id;
        } else {
          linkId = null;
          report.error = resolved.error;
        }
      }
      if (!linkId) {
        report.error ??= "no class subject link";
        console.log(`  class ${level} · ${entry.subject}: ${report.error}`);
        continue;
      }

      const link = await db.classSubject.findUnique({
        where: { id: linkId },
        select: { id: true, classId: true, subjectId: true },
      });
      if (!link) {
        report.error = "class subject vanished";
        continue;
      }
      report.classSubjectId = link.id;
      report.curriculumClassId =
        link.classId !== classRow.id ? link.classId : null;

      const processed = processedFiles.get(link.id) ?? new Set<string>();
      processedFiles.set(link.id, processed);
      if (processed.has(path)) {
        report.note = "shared curriculum already imported from the same file";
        console.log(
          `  class ${level} · ${entry.subject}: shared with class ${link.classId === classRow.id ? level : "owner"} · skipped`,
        );
        continue;
      }
      processed.add(path);

      const file = JSON.parse(readFileSync(path, "utf8")) as SubjectFile;
      const items = limit > 0 ? file.items.slice(0, limit) : file.items;
      report.total = items.length;
      const shapes = new Map(
        file.questionTypes.map((type) => [type.type, type.shape]),
      );

      if (backfillTypes) {
        const rows = await db.question.findMany({
          where: {
            classSubjectId: link.id,
            institutionId: null,
            deletedAt: null,
            fingerprint: { not: null },
          },
          select: { id: true, fingerprint: true, sourceType: true },
        });
        const byFingerprint = new Map<
          string,
          { id: string; sourceType: string | null }
        >();
        for (const row of rows) {
          if (row.fingerprint) byFingerprint.set(row.fingerprint, row);
        }

        const updates = new Map<string, string[]>();
        const seen = new Set<string>();
        let already = 0;
        let unmatched = 0;
        for (const item of items) {
          const converted = convertMedhabiQuestion(
            item,
            shapes.get(item.questionType),
            { includeImageQuestions },
          );
          if (!converted.ok) continue;
          const fingerprint = buildFingerprint(
            converted.question.kind,
            converted.question.payload,
          );
          if (!fingerprint || seen.has(fingerprint)) continue;
          seen.add(fingerprint);
          const row = byFingerprint.get(fingerprint);
          if (!row) {
            unmatched += 1;
            continue;
          }
          if (row.sourceType) {
            already += 1;
            continue;
          }
          const ids = updates.get(converted.question.sourceType) ?? [];
          ids.push(row.id);
          updates.set(converted.question.sourceType, ids);
        }

        report.alreadyLabelled = already;
        report.unmatched = unmatched;
        report.backfilled = [...updates.values()].reduce(
          (sum, ids) => sum + ids.length,
          0,
        );

        if (apply) {
          for (const [label, ids] of updates) {
            for (let start = 0; start < ids.length; start += BATCH) {
              await db.question.updateMany({
                where: { id: { in: ids.slice(start, start + BATCH) }, sourceType: null },
                data: { sourceType: label },
              });
            }
          }
        }

        console.log(
          `  class ${level} · ${entry.subject}: backfill ${apply ? "labelled" : "would label"} ${report.backfilled} · already ${already} · unmatched ${unmatched}`,
        );
        continue;
      }

      const chapterMap = chapterCache.get(link.id) ?? new Map<string, string>();
      chapterCache.set(link.id, chapterMap);
      const claimed = claimedChapters.get(link.id) ?? new Set<string>();
      claimedChapters.set(link.id, claimed);

      if (file.chapters.length > 0) {
        const existing = await db.chapter.findMany({
          where: { classSubjectId: link.id },
          select: { id: true, title: true, order: true },
          orderBy: { order: "asc" },
        });
        const byKey = new Map(
          existing.map((row) => [normalizeForCompare(row.title), row]),
        );
        const byLoose = new Map(
          existing
            .map((row) => [looseChapterKey(row.title), row] as const)
            .filter(([key]) => key.length >= 3),
        );
        let order = existing.reduce((max, row) => Math.max(max, row.order), 0);

        for (const chapter of file.chapters) {
          const title = chapterTitle(chapter);
          if (chapterMap.has(chapter.id)) {
            if (chapterMap.get(chapter.id)) report.chaptersMatched += 1;
            else report.chaptersCreated.push(title);
            continue;
          }

          const titleKey = normalizeForCompare(title);
          const rawKey = normalizeForCompare(chapter.name);
          const looseKey = looseChapterKey(chapter.name);
          let match =
            byKey.get(titleKey) ??
            byKey.get(rawKey) ??
            (looseKey.length >= 3 ? byLoose.get(looseKey) : undefined);
          if (match && claimed.has(match.id)) match = undefined;

          if (match) {
            chapterMap.set(chapter.id, match.id);
            claimed.add(match.id);
            if (match.title !== title) {
              const previous = match.title;
              if (apply) {
                await db.chapter.update({
                  where: { id: match.id },
                  data: { title, titleBn: title },
                });
              }
              match.title = title;
              byKey.set(titleKey, match);
              byLoose.set(looseKey, match);
              report.chaptersRenamed.push(`${previous} → ${title}`);
            }
            report.chaptersMatched += 1;
            continue;
          }

          if (apply) {
            const created = await createChapter(link.id, title, order);
            order = Math.max(order, created.order);
            chapterMap.set(chapter.id, created.id);
            claimed.add(created.id);
            byKey.set(titleKey, { id: created.id, title, order: created.order });
            byLoose.set(looseKey, { id: created.id, title, order: created.order });
          } else {
            chapterMap.set(chapter.id, "");
          }
          report.chaptersCreated.push(title);
        }
      }

      const fpKey = `${link.id}`;
      let fingerprints = fingerprintCache.get(fpKey);
      if (!fingerprints) {
        const rows = await db.question.findMany({
          where: {
            classSubjectId: link.id,
            institutionId: null,
            deletedAt: null,
            fingerprint: { not: null },
          },
          select: { fingerprint: true },
        });
        fingerprints = new Set(
          rows
            .map((row) => row.fingerprint)
            .filter((value): value is string => Boolean(value)),
        );
        fingerprintCache.set(fpKey, fingerprints);
      }
      const batchKey = `${link.id}`;
      const batchSeen = seenInBatch.get(batchKey) ?? new Set<string>();
      seenInBatch.set(batchKey, batchSeen);

      const orderInsensitive = new Map<string, number>();
      const pending: Prisma.QuestionCreateManyInput[] = [];

      for (const item of items) {
        const converted = convertMedhabiQuestion(
          item,
          shapes.get(item.questionType),
          { includeImageQuestions },
        );
        if (!converted.ok) {
          report.skipped[converted.reason] += 1;
          continue;
        }
        const question = converted.question;
        if (question.fallbackType) {
          report.fallbackTypes[question.sourceType] =
            (report.fallbackTypes[question.sourceType] ?? 0) + 1;
          if (
            question.kind === "CQ" &&
            !includeOtherTypes &&
            !isWrittenResponseType(question.sourceType)
          ) {
            report.excludedTypes[question.sourceType] =
              (report.excludedTypes[question.sourceType] ?? 0) + 1;
            continue;
          }
        }
        if (!parseQuestionPayload(question.payload)) {
          report.malformedPayloads += 1;
          continue;
        }

        if (question.kind === "MCQ" && "options" in question.payload) {
          const key = [
            normalizeForCompare(question.payload.stem),
            ...question.payload.options
              .map((option) => normalizeForCompare(option))
              .sort(),
          ].join("\u0001");
          orderInsensitive.set(key, (orderInsensitive.get(key) ?? 0) + 1);
        }

        const fingerprint = buildFingerprint(question.kind, question.payload);
        if (
          fingerprint &&
          (fingerprints.has(fingerprint) || batchSeen.has(fingerprint))
        ) {
          report.duplicates += 1;
          continue;
        }
        if (fingerprint) batchSeen.add(fingerprint);

        const chapterId = question.chapterSourceId
          ? chapterMap.get(question.chapterSourceId) || null
          : null;

        pending.push({
          institutionId: null,
          classId: link.classId,
          subjectId: link.subjectId,
          classSubjectId: link.id,
          chapterId,
          type: question.kind as QuestionType,
          status: "PUBLISHED",
          language: question.language,
          difficulty: question.difficulty,
          marks: question.marks,
          payload: question.payload as unknown as Prisma.InputJsonValue,
          searchText: buildSearchText(question.kind, question.payload),
          fingerprint,
          source: question.source,
          sourceType: question.sourceType,
          createdById: admin.id,
          unlisted: question.unlisted,
        });
      }

      report.orderInsensitiveCollisions = [...orderInsensitive.values()]
        .filter((count) => count > 1)
        .reduce((sum, count) => sum + (count - 1), 0);
      report.created = pending.length;

      if (apply) {
        for (let start = 0; start < pending.length; start += BATCH) {
          const created = await db.question.createManyAndReturn({
            data: pending.slice(start, start + BATCH),
            select: { id: true },
          });
          report.createdIds.push(...created.map((row) => row.id));
          if (report.createdIds.length % 5000 === 0) {
            console.log(
              `  class ${level} · ${entry.subject}: ${report.createdIds.length}/${pending.length}`,
            );
          }
        }
      }

      console.log(
        `  class ${level} · ${entry.subject}: total=${report.total} created=${report.created} duplicates=${report.duplicates} chapters +${report.chaptersCreated.length}/=${report.chaptersMatched}/~${report.chaptersRenamed.length} skipped=${JSON.stringify(report.skipped)}`,
      );
    }
  }

  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(
    reportPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        mode: apply ? "apply" : "dry-run",
        levels: [...levels],
        dir,
        reports,
      },
      null,
      2,
    ),
  );

  const totals = reports.reduce(
    (sum, report) => ({
      total: sum.total + report.total,
      created: sum.created + report.created,
      duplicates: sum.duplicates + report.duplicates,
      skipped: sum.skipped + Object.values(report.skipped).reduce((a, b) => a + b, 0),
      excluded: sum.excluded + Object.values(report.excludedTypes).reduce((a, b) => a + b, 0),
      chapters: sum.chapters + report.chaptersCreated.length,
    }),
    { total: 0, created: 0, duplicates: 0, skipped: 0, excluded: 0, chapters: 0 },
  );
  if (backfillTypes) {
    const labelled = reports.reduce((sum, report) => sum + (report.backfilled ?? 0), 0);
    const already = reports.reduce((sum, report) => sum + (report.alreadyLabelled ?? 0), 0);
    const unmatched = reports.reduce((sum, report) => sum + (report.unmatched ?? 0), 0);
    console.log(
      `\n${apply ? "Labelled" : "Would label"} ${labelled} of ${totals.total} items · already labelled ${already} · unmatched ${unmatched}`,
    );
  } else {
    console.log(
      `\n${apply ? "Created" : "Would create"} ${totals.created} of ${totals.total} items · duplicates ${totals.duplicates} · skipped ${totals.skipped} · excluded types ${totals.excluded} · chapters +${totals.chapters}`,
    );
  }
  console.log(`Report: ${reportPath}`);
  if (!apply) console.log("Dry run: pass --apply to write.");
  if (reports.some((report) => report.error && report.error !== "file not fetched yet")) {
    process.exitCode = 1;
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
