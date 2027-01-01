/**
 * Idempotent Board Questions Importer (`edunexam-import-v1` -> PostgreSQL + public/uploads/questions/)
 *
 * Safely imports extracted Bangladesh Board Exam questions into the global bank
 * (`institutionId = null`, `isBoardQuestion = true`, `boardName`, `boardYear`, `examLevel`),
 * copies cleaned diagram PNGs to `public/uploads/questions/`, upserts `MediaAsset` rows,
 * resolves target DB `classId` / `subjectId` / `classSubjectId` / `chapterId`, and
 * deduplicates per `(classSubjectId, type, fingerprint, boardName, boardYear)`.
 *
 * Usage:
 *   cmd /c "npx tsx scripts/import-board-questions.ts --dry-run"
 *   cmd /c "npx tsx scripts/import-board-questions.ts"
 *   cmd /c "npx tsx scripts/import-board-questions.ts --status=PUBLISHED --update-existing"
 *   cmd /c "npx tsx scripts/import-board-questions.ts --file=path/to/custom-batch.json"
 */

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Prisma, QuestionDifficulty, QuestionLanguage, QuestionStatus, QuestionType } from "@prisma/client";
import { db } from "../src/lib/db";
import { buildFingerprint } from "../src/lib/question-fingerprint";
import { parseQuestionPayload } from "../src/lib/questions";

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_INPUT = path.join(ROOT, "board-questions-preview", "extracted-questions.json");
const UPLOAD_REL_DIR = path.join("uploads", "questions");
const UPLOAD_ABS_DIR = path.join(ROOT, "public", UPLOAD_REL_DIR);

/** Fallback from production HSC 1st/2nd paper codes to base codes when running on a minimal local dev DB. */
const BASE_SUBJECT_FALLBACK: Record<string, string> = {
  PHYSICS1ST: "physics",
  PHYSICS2ND: "physics",
  CHEMISTRY1S: "chemistry",
  CHEMISTRY2N: "chemistry",
  BIOLOGY1ST: "biology",
  BIOLOGY2ND: "biology",
  HIGHERMATHE: "higher-math",
  HIGHERMATHE2: "higher-math",
  BUSINESS1: "business",
  BUSINESS2: "business",
  FINANCE1: "finance",
  FINANCE2: "finance",
  PRODUCTION1: "production",
  PRODUCTION2: "production",
  ISLAMICSTUD1: "islam",
  ISLAMICSTUD2: "islam",
};

type ImportRecord = {
  id: string;
  archivePaperId: string;
  classLevel: number;
  subjectCode: string;
  chapterId: string | null;
  chapterOrder: number | null;
  chapterTitle: string | null;
  chapterTitleBn: string | null;
  examLevel: string;
  boardEn: string;
  boardBn: string;
  year: number | null;
  boardYearTag: string;
  source: string;
  type: "MCQ" | "CQ";
  questionTypeKey: string | null;
  language: "BN" | "EN" | "MIXED";
  difficulty: "EASY" | "MEDIUM" | "HARD" | null;
  marks: number;
  valid: boolean;
  searchText: string;
  media: { localPath: string; role: string; enhanced?: boolean }[];
  payload: Record<string, unknown> | null;
};

function parseCliArgs() {
  const args: Record<string, string | boolean> = {};
  for (const raw of process.argv.slice(2)) {
    if (raw.startsWith("--")) {
      const eq = raw.indexOf("=");
      if (eq >= 0) args[raw.slice(2, eq)] = raw.slice(eq + 1);
      else args[raw.slice(2)] = true;
    }
  }
  return args;
}

function normalizeTokens(str: string): string[] {
  return str
    .toLowerCase()
    .replace(/অধ্যায়\s*[০-৯0-9]+\s*[:\-–—]*/g, " ")
    .replace(/(প্রথম|দ্বিতীয়|তৃতীয়|চতুর্থ|পঞ্চম|ষষ্ঠ|সপ্তম|অষ্টম|নবম|দশম)\s*অধ্যায়\s*[:\-–—]*/g, " ")
    .replace(/unit\s*\d+\s*[:\-–—]*/gi, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function resolveTargetChapterId(
  chapters: { id: string; order: number; title: string; titleBn: string | null }[],
  rec: ImportRecord,
): string | null {
  if (!chapters.length) return null;

  // 1. Exact ID match (production DB -> production IDs)
  if (rec.chapterId) {
    const exact = chapters.find((c) => c.id === rec.chapterId);
    if (exact) return exact.id;
  }

  // 2. Title token similarity
  const queryText = [rec.chapterTitleBn ?? "", rec.chapterTitle ?? ""].join(" ").trim();
  if (queryText) {
    const qTokens = new Set(normalizeTokens(queryText));
    if (qTokens.size > 0) {
      let bestId: string | null = null;
      let bestScore = 0;
      for (const ch of chapters) {
        const cTokens = normalizeTokens(`${ch.titleBn ?? ""} ${ch.title}`);
        if (!cTokens.length) continue;
        let overlap = 0;
        for (const tok of cTokens) {
          if (qTokens.has(tok)) overlap++;
        }
        const score = overlap / Math.max(qTokens.size, cTokens.length);
        if (score > bestScore) {
          bestScore = score;
          bestId = ch.id;
        }
      }
      if (bestId && bestScore >= 0.45) return bestId;
    }
  }

  // 3. Exact order fallback
  if (rec.chapterOrder !== null) {
    const byOrder = chapters.find((c) => c.order === rec.chapterOrder);
    if (byOrder) return byOrder.id;
  }

  return null;
}

function mimeFromExt(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  return "image/png";
}

function rewriteDiagramUrls(value: unknown, urlMap: Map<string, string>): unknown {
  if (typeof value === "string") {
    let out = value;
    for (const [oldRef, newUrl] of urlMap.entries()) {
      if (out.includes(oldRef)) out = out.split(oldRef).join(newUrl);
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.map((item) => rewriteDiagramUrls(item, urlMap));
  }
  if (value && typeof value === "object") {
    const obj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      obj[k] = rewriteDiagramUrls(v, urlMap);
    }
    return obj;
  }
  return value;
}

async function main() {
  const cli = parseCliArgs();
  const dryRun = Boolean(cli["dry-run"]);
  const updateExisting = Boolean(cli["update-existing"]);
  const isBoardQuestionFlag = cli["is-board"] === "false" ? false : true;
  const inputPath = typeof cli.file === "string" ? path.resolve(cli.file) : DEFAULT_INPUT;
  const inputBaseDir = path.dirname(inputPath);
  const statusRaw = typeof cli.status === "string" ? cli.status.toUpperCase() : "PUBLISHED";
  const targetStatus: QuestionStatus =
    statusRaw === "DRAFT" || statusRaw === "ARCHIVED" ? (statusRaw as QuestionStatus) : "PUBLISHED";
  const limit = typeof cli.limit === "string" ? Number.parseInt(cli.limit, 10) : 0;

  if (!fs.existsSync(inputPath)) {
    console.error(`Input file not found: ${inputPath}`);
    process.exit(1);
  }

  const bundle = JSON.parse(fs.readFileSync(inputPath, "utf8")) as {
    questions: ImportRecord[];
  };
  let records = bundle.questions ?? [];
  if (limit > 0) records = records.slice(0, limit);

  console.log(
    `=== EduNExam Board Questions Importer ===\n` +
      `Input: ${inputPath} (${records.length} rows) | status=${targetStatus} | dryRun=${dryRun} | updateExisting=${updateExisting}`,
  );

  // Load target DB taxonomy into memory once for fast resolution
  const [classes, subjects, classSubjects, sectionTypeTargets] = await Promise.all([
    db.class.findMany({ select: { id: true, level: true, curriculumClassId: true } }),
    db.subject.findMany({ select: { id: true, code: true } }),
    db.classSubject.findMany({
      include: {
        chapters: { select: { id: true, order: true, title: true, titleBn: true } },
      },
    }),
    db.primarySectionTypeTarget.findMany({
      where: { sectionType: { isActive: true } },
      select: {
        classId: true,
        subjectId: true,
        sectionType: { select: { key: true } },
      },
    }),
  ]);

  const classByLevel = new Map(classes.map((c) => [c.level, c]));
  const subjectByCode = new Map(subjects.map((s) => [s.code, s]));
  const csByPair = new Map(classSubjects.map((cs) => [`${cs.classId}|${cs.subjectId}`, cs]));
  const allowedKeysByPair = new Map<string, Set<string>>();
  for (const tg of sectionTypeTargets) {
    const k = `${tg.classId}|${tg.subjectId}`;
    let set = allowedKeysByPair.get(k);
    if (!set) {
      set = new Set();
      allowedKeysByPair.set(k, set);
    }
    set.add(tg.sectionType.key);
  }

  // Pre-load existing question keys for O(1) idempotent duplicate checking
  const existingBoardRows = await db.question.findMany({
    where: { institutionId: null, isBoardQuestion: isBoardQuestionFlag, deletedAt: null },
    select: {
      id: true,
      classSubjectId: true,
      type: true,
      fingerprint: true,
      boardName: true,
      boardYear: true,
    },
  });
  const existingMap = new Map<string, string>();
  for (const row of existingBoardRows) {
    if (!row.fingerprint) continue;
    const k = `${row.classSubjectId}|${row.type}|${row.fingerprint}|${row.boardName ?? ""}|${row.boardYear ?? ""}`;
    existingMap.set(k, row.id);
  }

  if (!dryRun) {
    fs.mkdirSync(UPLOAD_ABS_DIR, { recursive: true });
  }

  const mediaIdByKey = new Map<string, string>();

  const stats = {
    totalInput: records.length,
    imported: 0,
    updated: 0,
    skippedDuplicate: 0,
    skippedInvalid: 0,
    skippedNoClassSubject: 0,
    chaptersLinked: 0,
    diagramsUploaded: 0,
    missingDiagramFiles: 0,
    unlinkedSubjects: {} as Record<string, number>,
  };

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (!rec.valid || !rec.payload) {
      stats.skippedInvalid++;
      continue;
    }

    const cls = classByLevel.get(rec.classLevel);
    const ownerClassId = cls?.curriculumClassId ?? cls?.id ?? null;
    if (!ownerClassId) {
      stats.skippedNoClassSubject++;
      continue;
    }

    // Try exact code first, then base fallback for minimal dev DBs
    let subj = subjectByCode.get(rec.subjectCode);
    let cs = subj ? csByPair.get(`${ownerClassId}|${subj.id}`) : undefined;
    if (!cs && BASE_SUBJECT_FALLBACK[rec.subjectCode]) {
      const fb = subjectByCode.get(BASE_SUBJECT_FALLBACK[rec.subjectCode]);
      if (fb) {
        const fbCs = csByPair.get(`${ownerClassId}|${fb.id}`);
        if (fbCs) {
          subj = fb;
          cs = fbCs;
        }
      }
    }

    if (!subj || !cs) {
      stats.skippedNoClassSubject++;
      const uk = `C${rec.classLevel}|${rec.subjectCode}`;
      stats.unlinkedSubjects[uk] = (stats.unlinkedSubjects[uk] || 0) + 1;
      continue;
    }

    // Handle local diagram assets
    const urlMap = new Map<string, string>();
    const mediaIds: string[] = [];
    for (const m of rec.media ?? []) {
      const srcAbs = path.join(inputBaseDir, m.localPath);
      if (!fs.existsSync(srcAbs)) {
        stats.missingDiagramFiles++;
        continue;
      }
      const safeBase = path.basename(m.localPath);
      const destFileName = `board-${rec.archivePaperId}-${safeBase}`;
      const destKey = `${UPLOAD_REL_DIR.replaceAll("\\", "/")}/${destFileName}`;
      const destUrl = `/${destKey}`;
      urlMap.set(`./${m.localPath}`, destUrl);
      urlMap.set(m.localPath, destUrl);

      if (!dryRun) {
        let mediaId = mediaIdByKey.get(destKey);
        if (!mediaId) {
          const bytes = fs.readFileSync(srcAbs);
          const destAbs = path.join(UPLOAD_ABS_DIR, destFileName);
          if (!fs.existsSync(destAbs)) {
            fs.writeFileSync(destAbs, bytes);
          }
          const checksum = createHash("sha256").update(bytes).digest("hex");
          const asset = await db.mediaAsset.upsert({
            where: { key: destKey },
            create: {
              institutionId: null,
              key: destKey,
              url: destUrl,
              mimeType: mimeFromExt(destFileName),
              size: bytes.length,
              checksum,
            },
            update: {
              url: destUrl,
              size: bytes.length,
              checksum,
            },
            select: { id: true },
          });
          mediaId = asset.id;
          mediaIdByKey.set(destKey, mediaId);
          stats.diagramsUploaded++;
        }
        mediaIds.push(mediaId);
      } else {
        stats.diagramsUploaded++;
      }
    }

    const finalPayloadRaw =
      urlMap.size > 0 ? rewriteDiagramUrls(rec.payload, urlMap) : rec.payload;
    const parsedPayload = parseQuestionPayload(finalPayloadRaw);
    if (!parsedPayload) {
      stats.skippedInvalid++;
      continue;
    }

    const fp = buildFingerprint(rec.type, parsedPayload);
    const rowIsBoard = typeof (rec as { isBoard?: boolean }).isBoard === "boolean"
      ? Boolean((rec as { isBoard?: boolean }).isBoard)
      : isBoardQuestionFlag;
    const boardName = rowIsBoard ? rec.boardEn?.trim() || null : null;
    const boardYear = rowIsBoard ? rec.year ?? null : null;
    const dedupeKey = fp
      ? `${cs.id}|${rec.type}|${fp}|${boardName ?? ""}|${boardYear ?? ""}`
      : null;

    const chapterId = resolveTargetChapterId(cs.chapters, rec);
    if (chapterId) stats.chaptersLinked++;

    // Ensure questionTypeKey is valid on target DB (fallback safely if local dev DB differs)
    const allowedSet = allowedKeysByPair.get(`${ownerClassId}|${subj.id}`);
    let qTypeKey = rec.questionTypeKey;
    if (allowedSet && qTypeKey && !allowedSet.has(qTypeKey)) {
      if (qTypeKey === "right_form_of_verbs_box" && allowedSet.has("right_form_of_verbs")) {
        qTypeKey = "right_form_of_verbs";
      } else if (qTypeKey === "transformation_of_sentences" && allowedSet.has("changing_sentences")) {
        qTypeKey = "changing_sentences";
      }
    }

    const existingId = dedupeKey ? existingMap.get(dedupeKey) : undefined;
    if (existingId) {
      if (updateExisting && !dryRun) {
        await db.question.update({
          where: { id: existingId },
          data: {
            chapterId,
            questionTypeKey: qTypeKey,
            payload: parsedPayload as unknown as Prisma.InputJsonValue,
            searchText: rec.searchText,
            source: rec.boardYearTag || rec.source,
            examLevel: rec.examLevel || null,
          },
        });
        stats.updated++;
      } else {
        stats.skippedDuplicate++;
      }
      continue;
    }

    if (!dryRun) {
      const created = await db.question.create({
        data: {
          institutionId: null,
          classId: ownerClassId,
          subjectId: subj.id,
          classSubjectId: cs.id,
          chapterId,
          type: rec.type as QuestionType,
          status: targetStatus,
          language: (rec.language || "BN") as QuestionLanguage,
          difficulty: (rec.difficulty ?? null) as QuestionDifficulty | null,
          marks: rec.marks ?? 1,
          payload: parsedPayload as unknown as Prisma.InputJsonValue,
          questionTypeKey: qTypeKey,
          searchText: rec.searchText,
          fingerprint: fp,
          source: rec.boardYearTag || rec.source,
          sourceType: null,
          isBoardQuestion: rowIsBoard,
          boardName,
          boardYear,
          examLevel: rec.examLevel || null,
          unlisted: false,
          ...(mediaIds.length > 0
            ? {
                media: {
                  create: mediaIds.map((mediaId, idx) => ({
                    mediaId,
                    role: "STEM",
                    order: idx,
                  })),
                },
              }
            : {}),
        },
        select: { id: true },
      });
      if (dedupeKey) existingMap.set(dedupeKey, created.id);
    } else if (dedupeKey) {
      existingMap.set(dedupeKey, "dry-run");
    }

    stats.imported++;
    if ((i + 1) % 500 === 0) {
      console.log(`Progress: ${i + 1}/${records.length} (imported=${stats.imported}, skippedDup=${stats.skippedDuplicate})`);
    }
  }

  console.log("\n=== IMPORT COMPLETE ===");
  console.log(JSON.stringify(stats, null, 2));
  await db.$disconnect();
}

main().catch(async (err) => {
  console.error("Board import failed:", err);
  await db.$disconnect();
  process.exit(1);
});
