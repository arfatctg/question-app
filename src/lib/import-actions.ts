"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ImportRowStatus, Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getT } from "@/i18n/server";
import type { ActionState } from "@/lib/form-state";
import {
  draftFromRow,
  mapHeaders,
  mapRow,
  nameKeys,
  resolvePlacement,
  type MappedRow,
  type TaxonomyIndex,
} from "@/lib/imports/rows";
import { parseSpreadsheet, type Sheet } from "@/lib/imports/spreadsheet";
import { PERMISSIONS } from "@/lib/permissions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import { validateQuestionDraft, type QuestionDraft } from "@/lib/questions";
import { defaultQuestionTypeForShape } from "@/lib/section-types";
import { canMaster } from "@/lib/session";
import { storeImportFile } from "@/lib/storage";

type StoredRow = {
  row: MappedRow;
  draft: QuestionDraft;
  placement: {
    classId: string;
    classSubjectId: string;
    subjectId: string;
    chapterId: string | null;
    lessonId: string | null;
  };
  preview: string;
};

async function requireImportAccess() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/master/imports");
  if (!canMaster(session, PERMISSIONS.questionImport)) redirect("/master?denied=1");
  return session;
}

/** Global bank imports only for now; institutionId stays null. */
const IMPORT_SCOPE = { institutionId: null } as const;

async function loadTaxonomy(): Promise<TaxonomyIndex> {
  const links = await db.classSubject.findMany({
    where: { isActive: true, class: { isActive: true }, subject: { isActive: true } },
    orderBy: { class: { level: "asc" } },
    select: {
      id: true,
      subjectId: true,
      class: { select: { id: true, name: true, nameBn: true } },
      subject: { select: { name: true, nameBn: true } },
      chapters: {
        orderBy: { order: "asc" },
        select: {
          id: true,
          title: true,
          titleBn: true,
          lessons: {
            orderBy: { order: "asc" },
            select: { id: true, title: true, titleBn: true },
          },
        },
      },
    },
  });

  const classes = new Map<string, TaxonomyIndex["classes"][number]>();

  for (const link of links) {
    let entry = classes.get(link.class.id);
    if (!entry) {
      entry = {
        id: link.class.id,
        keys: nameKeys(link.class.name, link.class.nameBn),
        subjects: [],
      };
      classes.set(link.class.id, entry);
    }
    entry.subjects.push({
      classSubjectId: link.id,
      subjectId: link.subjectId,
      classId: link.class.id,
      keys: nameKeys(link.subject.name, link.subject.nameBn),
      chapters: link.chapters.map((chapter) => ({
        id: chapter.id,
        keys: nameKeys(chapter.title, chapter.titleBn),
        lessons: chapter.lessons.map((lesson) => ({
          id: lesson.id,
          keys: nameKeys(lesson.title, lesson.titleBn),
        })),
      })),
    });
  }

  // A class that shares another class's curriculum can be named in the sheet;
  // its rows are stored against the owner's class and links.
  const aliases = await db.class.findMany({
    where: { isActive: true, curriculumClassId: { not: null } },
    orderBy: { level: "asc" },
    select: { id: true, name: true, nameBn: true, curriculumClassId: true },
  });

  for (const alias of aliases) {
    if (!alias.curriculumClassId || classes.has(alias.id)) continue;
    const owner = classes.get(alias.curriculumClassId);
    if (!owner) continue;
    classes.set(alias.id, {
      id: alias.id,
      keys: nameKeys(alias.name, alias.nameBn),
      subjects: owner.subjects,
    });
  }

  return { classes: Array.from(classes.values()) };
}

function describeSheetProblem(sheet: Sheet) {
  if (sheet.headers.length === 0) return "The first row must contain column headers.";
  const fields = mapHeaders(sheet.headers);
  if (!fields.includes("stem")) {
    return 'No "stem" column found. Download the template to see the expected headers.';
  }
  if (!fields.includes("class") || !fields.includes("subject")) {
    return 'The sheet needs both a "class" and a "subject" column.';
  }
  return null;
}

export async function startQuestionImport(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireImportAccess();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { error: t("Choose a .csv or .xlsx file to import.") };
  }

  const parsed = await parseSpreadsheet(file);
  if (!parsed.ok) return { error: t.text(parsed.error) };

  const problem = describeSheetProblem(parsed.sheet);
  if (problem) return { error: t.text(problem) };

  const stored = await storeImportFile(file);
  if (!stored.ok) return { error: t.text(stored.error) };

  const taxonomy = await loadTaxonomy();
  const fields = mapHeaders(parsed.sheet.headers);

  const job = await db.importJob.create({
    data: {
      ...IMPORT_SCOPE,
      kind: parsed.kind,
      status: "PROCESSING",
      fileName: file.name.slice(0, 200),
      storageKey: stored.file.key,
      totalRows: parsed.sheet.rows.length,
      createdById: session.user.id,
    },
    select: { id: true },
  });

  const existing = await db.question.findMany({
    where: { ...IMPORT_SCOPE, deletedAt: null },
    select: { classSubjectId: true, type: true, fingerprint: true },
  });
  const taken = new Set(
    existing
      .filter((row) => row.fingerprint)
      .map((row) => `${row.classSubjectId}:${row.type}:${row.fingerprint}`),
  );

  const rows: Prisma.ImportRowCreateManyInput[] = [];
  let valid = 0;
  let invalid = 0;
  let duplicates = 0;

  parsed.sheet.rows.forEach((cells, index) => {
    const rowNumber = index + 2;
    const mapped = mapRow(cells, fields);

    const fail = (error: string, status: ImportRowStatus = "INVALID") => {
      if (status === "INVALID") invalid += 1;
      else duplicates += 1;
      rows.push({
        jobId: job.id,
        rowNumber,
        raw: { row: mapped },
        status,
        error: error.slice(0, 500),
      });
    };

    const placement = resolvePlacement(mapped, taxonomy);
    if (!placement.ok) {
      fail(placement.error);
      return;
    }

    const built = draftFromRow(mapped);
    if (!built.ok) {
      fail(built.error);
      return;
    }

    const validation = validateQuestionDraft(built.draft);
    if (!validation.ok) {
      fail(validation.error);
      return;
    }

    const fingerprint = buildFingerprint(built.draft.type, validation.payload);
    const key = `${placement.placement.classSubjectId}:${built.draft.type}:${fingerprint}`;
    if (fingerprint && taken.has(key)) {
      fail("Already in the question bank; row skipped.", "SKIPPED");
      return;
    }
    if (fingerprint) taken.add(key);

    const payload: StoredRow = {
      row: mapped,
      draft: built.draft,
      placement: placement.placement,
      preview: built.preview,
    };

    valid += 1;
    rows.push({
      jobId: job.id,
      rowNumber,
      raw: payload as unknown as Prisma.InputJsonValue,
      status: "VALID",
    });
  });

  if (rows.length > 0) {
    await db.importRow.createMany({ data: rows });
  }

  await db.importJob.update({
    where: { id: job.id },
    data: {
      status: "REVIEW",
      processedRows: rows.length,
      failedRows: invalid,
    },
  });

  await recordAudit({
    action: "question.imported",
    entityType: "ImportJob",
    entityId: job.id,
    actorId: session.user.id,
    metadata: { totalRows: parsed.sheet.rows.length, valid, invalid, duplicates },
  });

  revalidatePath("/master/imports");
  redirect(`/master/imports/${job.id}`);
}

export async function commitQuestionImport(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireImportAccess();
  const jobId = formData.get("jobId");
  if (typeof jobId !== "string" || !jobId) {
    return { error: t("Import job is missing.") };
  }

  const job = await db.importJob.findFirst({
    where: { id: jobId, ...IMPORT_SCOPE },
    select: { id: true, status: true },
  });
  if (!job) return { error: t("That import could not be found.") };
  if (job.status !== "REVIEW") {
    return { error: t("This import has already been committed or failed.") };
  }

  const pending = await db.importRow.findMany({
    where: { jobId: job.id, status: "VALID" },
    orderBy: { rowNumber: "asc" },
    select: { id: true, raw: true },
  });

  if (pending.length === 0) {
    return { error: t("There are no valid rows to import.") };
  }

  let imported = 0;

  const typeKeys = new Map<string, string | null>();
  async function typeKeyFor(placement: StoredRow["placement"], type: QuestionDraft["type"]) {
    const cacheKey = `${placement.classSubjectId}:${type}`;
    if (!typeKeys.has(cacheKey)) {
      const fallback = await defaultQuestionTypeForShape(
        placement.classId,
        placement.subjectId,
        type === "MCQ" ? "mcq" : "parts",
      );
      typeKeys.set(cacheKey, fallback?.key ?? null);
    }
    return typeKeys.get(cacheKey) ?? null;
  }

  for (let index = 0; index < pending.length; index += 50) {
    const chunk = pending.slice(index, index + 50);

    await db.$transaction(
      async (tx) => {
        for (const row of chunk) {
          const stored = row.raw as unknown as StoredRow;
          if (!stored?.draft || !stored.placement) continue;

          const validation = validateQuestionDraft(stored.draft);
          if (!validation.ok) {
            await tx.importRow.update({
              where: { id: row.id },
              data: { status: "INVALID", error: validation.error },
            });
            continue;
          }

          const question = await tx.question.create({
            data: {
              institutionId: null,
              ...stored.placement,
              type: stored.draft.type,
              questionTypeKey: await typeKeyFor(stored.placement, stored.draft.type),
              language: stored.draft.language,
              status: "DRAFT",
              marks: validation.marks,
              payload: validation.payload,
              searchText: validation.searchText,
              fingerprint: buildFingerprint(stored.draft.type, validation.payload),
              source: stored.draft.source || null,
              createdById: session.user.id,
            },
            select: { id: true },
          });

          await tx.importRow.update({
            where: { id: row.id },
            data: { status: "IMPORTED", questionId: question.id, error: null },
          });
          imported += 1;
        }
      },
      { timeout: 30_000 },
    );
  }

  const failed = await db.importRow.count({
    where: { jobId: job.id, status: { in: ["INVALID"] } },
  });

  await db.importJob.update({
    where: { id: job.id },
    data: {
      status: imported > 0 ? "COMPLETED" : "FAILED",
      processedRows: imported,
      failedRows: failed,
      error: imported > 0 ? null : "No rows could be imported.",
    },
  });

  await recordAudit({
    action: "question.import_committed",
    entityType: "ImportJob",
    entityId: job.id,
    actorId: session.user.id,
    metadata: { imported, failed },
  });

  revalidatePath("/master", "layout");
  redirect(`/master/imports/${job.id}?committed=1`);
}
