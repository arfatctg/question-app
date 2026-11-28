"use server";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import {
  derivePrimaryScanStatus,
  extractPrimaryScanSections,
  mergePrimaryScanSections,
  type PrimaryScanKind,
  type PrimaryScanOutput,
  type PrimaryScanPage,
} from "@/lib/ai/primary-scan";
import { recordAudit } from "@/lib/audit";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { isPrimaryLevel, type GroupItem } from "@/lib/group-kinds";
import { PERMISSIONS } from "@/lib/permissions";
import {
  listPrimarySections,
  savePrimarySection,
} from "@/lib/primary-section-actions";
import { normalizeForCompare, stripHtml } from "@/lib/questions";
import { consumeQuota, QUOTA, releaseQuota } from "@/lib/quota";
import { sectionTypeForTarget, sectionTypesForSubject } from "@/lib/section-types";
import { storeUpload } from "@/lib/storage";
import { requireWriteAccess } from "@/lib/subscription-access";
import { chaptersBelongTo, resolveClassSubjectForWrite } from "@/lib/taxonomy-alias";
import { can, requireTenant } from "@/lib/tenant";

const MAX_SCAN_PAGES = 20;
const SCAN_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

export type PrimaryScanBatchResult =
  | { ok: true; jobId: string }
  | { ok: false; error: string };

export type PrimaryScanPageResult =
  | { ok: true; items: number }
  | { ok: false; error: string };

export type PrimaryScanSectionInput = {
  groupKind: string;
  chapterId: string;
  items: GroupItem[];
};

export type PrimaryScanSectionResult = {
  groupKind: string;
  added: number;
  skipped: number;
  error?: string;
};

export type PrimaryScanCommitResult = {
  ok: boolean;
  committed: boolean;
  error?: string;
  sections: PrimaryScanSectionResult[];
};

function itemKey(item: GroupItem) {
  return `${normalizeForCompare(item.prompt)}|${normalizeForCompare(item.answer ?? "")}`;
}

function cleanItem(item: GroupItem, shape: string): GroupItem | null {
  const prompt = stripHtml(item.prompt).trim().slice(0, 300);
  if (!prompt) return null;

  const cleaned: GroupItem = { prompt };
  const answer = stripHtml(item.answer ?? "").trim().slice(0, 300);
  if (answer) cleaned.answer = answer;

  if (shape === "mcq") {
    const options = (item.options ?? [])
      .map((option) => stripHtml(option).trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 6);
    if (options.length >= 2) {
      cleaned.options = options;
      if (
        typeof item.correctIndex === "number" &&
        Number.isInteger(item.correctIndex) &&
        item.correctIndex >= 0 &&
        item.correctIndex < options.length
      ) {
        cleaned.correctIndex = item.correctIndex;
      }
    }
  }

  return cleaned;
}

async function loadPrimaryScanJob(institutionId: string, jobId: string) {
  return db.aiJob.findFirst({
    where: { id: jobId, institutionId, kind: "SCAN_PRIMARY" },
    select: {
      id: true,
      output: true,
      provider: true,
      model: true,
      tokensUsed: true,
    },
  });
}

function scanOutput(
  output: Partial<PrimaryScanOutput>,
  pages: PrimaryScanPage[],
): PrimaryScanOutput {
  return {
    surface: "primary-scan",
    sections: output.sections ?? [],
    allowedKinds: output.allowedKinds ?? [],
    className: output.className ?? "",
    classNameBn: output.classNameBn ?? null,
    subjectName: output.subjectName ?? "",
    subjectNameBn: output.subjectNameBn ?? null,
    classId: output.classId ?? "",
    classSubjectId: output.classSubjectId ?? "",
    committedSections: output.committedSections,
    committedAt: output.committedAt,
    pages,
  };
}

/**
 * Starts a primary paper scan before anything is uploaded, so one AiJob holds
 * the whole paper and each page can be read (and resumed) on its own.
 */
export async function createPrimaryScanBatch(input: {
  classId: string;
  classSubjectId: string;
  files: { name: string; mimeType: string }[];
}): Promise<PrimaryScanBatchResult> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return {
      ok: false,
      error: t("You do not have permission to scan question papers."),
    };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const files = Array.isArray(input?.files) ? input.files : [];
  if (files.length === 0) {
    return { ok: false, error: t("Choose an image or PDF of the question paper.") };
  }
  if (files.length > MAX_SCAN_PAGES) {
    return {
      ok: false,
      error: t("A scan can hold up to {count} pages.", { count: MAX_SCAN_PAGES }),
    };
  }
  for (const file of files) {
    if (!file || typeof file.name !== "string" || !SCAN_MIME_TYPES.has(file.mimeType)) {
      return {
        ok: false,
        error: t("Upload a PNG, JPEG, WebP, GIF or PDF file."),
      };
    }
  }

  const link = await resolveClassSubjectForWrite(
    input.classId,
    input.classSubjectId,
  );
  if (!link.ok) return { ok: false, error: t.text(link.error) };

  const [classroom, subject] = await Promise.all([
    db.class.findUnique({
      where: { id: link.link.classId },
      select: { name: true, nameBn: true, level: true },
    }),
    db.subject.findUnique({
      where: { id: link.link.subjectId },
      select: { id: true, name: true, nameBn: true },
    }),
  ]);
  if (!classroom || !subject || !isPrimaryLevel(classroom.level)) {
    return {
      ok: false,
      error: t("Primary sections are only for classes 1 to 5."),
    };
  }

  const types = await sectionTypesForSubject(classroom.level, subject.id);
  if (types.length === 0) {
    return {
      ok: false,
      error: t("Primary sections are not set up for this class and subject yet."),
    };
  }

  const allowedKinds: PrimaryScanKind[] = types.map((type) => ({
    key: type.key,
    label: type.label,
    labelBn: type.labelBn,
    instruction: type.instruction,
    instructionBn: type.instructionBn,
    shape: type.shape,
    perItemMarks: type.perItemMarks,
    defaultChoose: type.defaultChoose,
  }));

  const pages: PrimaryScanPage[] = files.map((file, index) => ({
    index,
    fileName: (file.name.trim() || `Page ${index + 1}`).slice(0, 200),
    mimeType: file.mimeType,
    status: "queued",
  }));

  const output: PrimaryScanOutput = {
    surface: "primary-scan",
    sections: [],
    allowedKinds,
    className: classroom.name,
    classNameBn: classroom.nameBn,
    subjectName: subject.name,
    subjectNameBn: subject.nameBn,
    classId: link.link.classId,
    classSubjectId: link.link.id,
    pages,
  };

  const job = await db.aiJob.create({
    data: {
      institutionId: tenant.institution.id,
      kind: "SCAN_PRIMARY",
      status: "PROCESSING",
      createdById: tenant.user.id,
      output: output as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });

  revalidatePath("/add");
  return { ok: true, jobId: job.id };
}

/** Stores one page of a primary scan; each page keeps its own request size. */
export async function uploadPrimaryScanPage(
  jobId: string,
  index: number,
  formData: FormData,
): Promise<PrimaryScanPageResult> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return {
      ok: false,
      error: t("You do not have permission to scan question papers."),
    };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const job = await loadPrimaryScanJob(tenant.institution.id, jobId);
  if (!job) return { ok: false, error: t("That scan could not be found.") };

  const output = (job.output ?? {}) as Partial<PrimaryScanOutput>;
  const pages = Array.isArray(output.pages) ? [...output.pages] : [];
  const page = Number.isInteger(index) ? pages[index] : undefined;
  if (!page) return { ok: false, error: t("That page is not part of this scan.") };
  if (page.status === "done") {
    return { ok: true, items: page.itemsFound ?? 0 };
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, error: t("Choose an image or PDF of the question paper.") };
  }

  const stored = await storeUpload(file, "extractions", { allowPdf: true });
  if (!stored.ok) return { ok: false, error: t.text(stored.error) };

  pages[index] = {
    ...page,
    fileName: (file.name.trim() || page.fileName).slice(0, 200),
    mimeType: stored.file.mimeType,
    key: stored.file.key,
    url: stored.file.url,
    status: "reading",
    error: undefined,
  };

  await db.aiJob.update({
    where: { id: job.id },
    data: {
      output: scanOutput(output, pages) as unknown as Prisma.InputJsonValue,
    },
  });

  revalidatePath(`/add/primary-scan/${job.id}`);
  return { ok: true, items: 0 };
}

/**
 * Reads one uploaded primary page and charges one scan. A provider error or a
 * page with no items refunds that scan and can be retried on its own.
 */
export async function readPrimaryScanPage(
  jobId: string,
  index: number,
): Promise<PrimaryScanPageResult> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return {
      ok: false,
      error: t("You do not have permission to scan question papers."),
    };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const job = await loadPrimaryScanJob(tenant.institution.id, jobId);
  if (!job) return { ok: false, error: t("That scan could not be found.") };

  const output = (job.output ?? {}) as Partial<PrimaryScanOutput>;
  const pages = Array.isArray(output.pages) ? [...output.pages] : [];
  const page = Number.isInteger(index) ? pages[index] : undefined;
  if (!page) return { ok: false, error: t("That page is not part of this scan.") };
  if (page.status === "done") {
    return { ok: true, items: page.itemsFound ?? 0 };
  }
  if (!page.key) {
    return { ok: false, error: t("Upload this page before reading it.") };
  }
  if (!page.key.startsWith("uploads/extractions/") || page.key.includes("..")) {
    return { ok: false, error: t("That page could not be read.") };
  }

  const quota = await consumeQuota(tenant.institution.id, QUOTA.extraction);
  if (!quota.ok) return { ok: false, error: t.text(quota.error) };

  async function fail(error: string, release: boolean): Promise<PrimaryScanPageResult> {
    if (release) await releaseQuota(tenant.institution.id, QUOTA.extraction);
    const failedPages = pages.map((row, rowIndex) =>
      rowIndex === index
        ? { ...row, status: "failed" as const, error: error.slice(0, 500), itemsFound: 0 }
        : row,
    );
    await db.aiJob.update({
      where: { id: job!.id },
      data: {
        status: derivePrimaryScanStatus(failedPages),
        output: scanOutput(output, failedPages) as unknown as Prisma.InputJsonValue,
      },
    });
    revalidatePath(`/add/primary-scan/${job!.id}`);
    revalidatePath("/add");
    return { ok: false, error: t.text(error) };
  }

  let bytes: Buffer;
  try {
    bytes = await readFile(
      path.join(process.cwd(), "public", ...page.key.split("/")),
    );
  } catch {
    return fail("That page's file is no longer available. Upload it again.", true);
  }

  const result = await extractPrimaryScanSections({
    bytes,
    mimeType: page.mimeType,
    fileName: page.fileName,
    className: output.className ?? "",
    classNameBn: output.classNameBn,
    subjectName: output.subjectName ?? "",
    subjectNameBn: output.subjectNameBn,
    types: output.allowedKinds ?? [],
  });
  if (!result.ok) return fail(result.error, true);

  const itemsFound = result.sections.reduce(
    (sum, section) => sum + section.items.length,
    0,
  );
  if (itemsFound === 0) {
    return fail("No items were found on that page.", true);
  }

  const sections = mergePrimaryScanSections(output.sections ?? [], result.sections);
  const donePages: PrimaryScanPage[] = pages.map((row, rowIndex) => {
    if (rowIndex !== index) return row;
    const next: PrimaryScanPage = {
      ...row,
      status: "done",
      itemsFound,
      provider: result.provider,
      model: result.model,
      tokensUsed: result.tokensUsed,
    };
    delete next.error;
    return next;
  });

  await db.aiJob.update({
    where: { id: job.id },
    data: {
      status: derivePrimaryScanStatus(donePages),
      provider: job.provider ?? result.provider,
      model: job.model ?? result.model,
      tokensUsed: (job.tokensUsed ?? 0) + (result.tokensUsed ?? 0),
      output: scanOutput(
        { ...output, sections },
        donePages,
      ) as unknown as Prisma.InputJsonValue,
    },
  });

  await recordAudit({
    action: "question.extracted",
    entityType: "AiJob",
    entityId: job.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      fileName: page.fileName,
      page: index + 1,
      sections: result.sections.length,
      items: itemsFound,
      model: result.model,
    },
  });

  revalidatePath(`/add/primary-scan/${job.id}`);
  revalidatePath("/add");
  return { ok: true, items: itemsFound };
}

/** Appends the reviewed sections to the primary bank, one saved section per type. */
export async function commitPrimaryScan(input: {
  jobId: string;
  sections: PrimaryScanSectionInput[];
}): Promise<PrimaryScanCommitResult> {
  const t = await getT();
  const tenant = await requireTenant();
  if (
    !can(tenant, PERMISSIONS.questionImport) ||
    !can(tenant, PERMISSIONS.questionCreate)
  ) {
    return {
      ok: false,
      committed: false,
      error: t("You do not have permission to create questions."),
      sections: [],
    };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) {
    return { ok: false, committed: false, error: t.text(write.error), sections: [] };
  }

  const job = await loadPrimaryScanJob(tenant.institution.id, input.jobId);
  if (!job) {
    return {
      ok: false,
      committed: false,
      error: t("That scan could not be found."),
      sections: [],
    };
  }

  const output = (job.output ?? {}) as Partial<PrimaryScanOutput>;
  if (output.committedAt) {
    return { ok: true, committed: true, sections: [] };
  }
  if (output.surface !== "primary-scan" || !output.classId || !output.classSubjectId) {
    return {
      ok: false,
      committed: false,
      error: t("That scan could not be read."),
      sections: [],
    };
  }

  const link = await resolveClassSubjectForWrite(
    output.classId,
    output.classSubjectId,
  );
  if (!link.ok) {
    return { ok: false, committed: false, error: t.text(link.error), sections: [] };
  }
  const classroom = await db.class.findUnique({
    where: { id: link.link.classId },
    select: { level: true },
  });
  if (!classroom || !isPrimaryLevel(classroom.level)) {
    return {
      ok: false,
      committed: false,
      error: t("Primary sections are only for classes 1 to 5."),
      sections: [],
    };
  }

  const requested = Array.isArray(input.sections) ? input.sections : [];
  if (requested.length === 0) {
    return {
      ok: false,
      committed: false,
      error: t("Choose at least one section to add."),
      sections: [],
    };
  }

  const allowed = new Map(
    (output.allowedKinds ?? []).map((kind) => [kind.key, kind]),
  );
  const chapterIds = requested.flatMap((section) =>
    section.chapterId ? [section.chapterId] : [],
  );
  if (!(await chaptersBelongTo(chapterIds, link.link.id))) {
    return {
      ok: false,
      committed: false,
      error: t("One of the chosen chapters does not belong to the chosen subject."),
      sections: [],
    };
  }

  const existing = await listPrimarySections({
    scope: "institution",
    classId: link.link.classId,
    subjectId: link.link.subjectId,
  });
  const bankKeys = new Map<string, Set<string>>();
  if (existing.ok) {
    for (const section of existing.sections) {
      bankKeys.set(
        section.payload.groupKind,
        new Set(section.payload.items.map(itemKey)),
      );
    }
  }

  const alreadyCommitted = new Set(output.committedSections ?? []);
  const results: PrimaryScanSectionResult[] = [];
  const savedKinds: string[] = [];

  for (const section of requested) {
    const kind = typeof section.groupKind === "string" ? section.groupKind : "";
    const rawItems = Array.isArray(section.items) ? section.items : [];

    if (alreadyCommitted.has(kind)) {
      results.push({ groupKind: kind, added: 0, skipped: rawItems.length });
      continue;
    }
    const kindDef = allowed.get(kind);
    if (!kindDef) {
      results.push({
        groupKind: kind,
        added: 0,
        skipped: rawItems.length,
        error: t("That section type is not offered for this class and subject."),
      });
      continue;
    }
    const type = await sectionTypeForTarget(kind, classroom.level, link.link.subjectId);
    if (!type) {
      results.push({
        groupKind: kind,
        added: 0,
        skipped: rawItems.length,
        error: t("That section type is not offered for this class and subject."),
      });
      continue;
    }

    const known = bankKeys.get(kind) ?? new Set<string>();
    const fresh: GroupItem[] = [];
    let skipped = 0;
    for (const raw of rawItems) {
      const item = cleanItem(raw, kindDef.shape);
      if (!item) {
        skipped += 1;
        continue;
      }
      if (section.chapterId) item.chapterId = section.chapterId;
      const key = itemKey(item);
      if (known.has(key)) {
        skipped += 1;
        continue;
      }
      known.add(key);
      fresh.push(item);
    }

    if (fresh.length === 0) {
      results.push({ groupKind: kind, added: 0, skipped });
      savedKinds.push(kind);
      continue;
    }

    const saved = await savePrimarySection({
      scope: "institution",
      classId: link.link.classId,
      classSubjectId: link.link.id,
      sectionTypeId: type.id,
      items: fresh,
      append: true,
      status: null,
    });
    if (!saved.ok) {
      results.push({
        groupKind: kind,
        added: 0,
        skipped,
        error: saved.error,
      });
      continue;
    }

    bankKeys.set(kind, known);
    savedKinds.push(kind);
    results.push({ groupKind: kind, added: fresh.length, skipped });
  }

  const failures = results.filter((result) => result.error);
  const committed = failures.length === 0;
  const nextCommitted = Array.from(
    new Set([...(output.committedSections ?? []), ...savedKinds]),
  );
  const added = results.reduce((sum, result) => sum + result.added, 0);

  await db.aiJob.update({
    where: { id: job.id },
    data: {
      output: scanOutput(
        {
          ...output,
          committedSections: nextCommitted,
          committedAt: committed ? new Date().toISOString() : output.committedAt,
        },
        Array.isArray(output.pages) ? output.pages : [],
      ) as unknown as Prisma.InputJsonValue,
    },
  });

  if (added > 0) {
    await recordAudit({
      action: "question.created",
      entityType: "AiJob",
      entityId: job.id,
      institutionId: tenant.institution.id,
      actorId: tenant.user.id,
      metadata: { scan: "primary", sections: results.length, items: added },
    });
  }

  revalidatePath("/add");
  revalidatePath("/library");
  revalidatePath("/papers");
  revalidatePath(`/add/primary-scan/${job.id}`);

  return {
    ok: committed,
    committed,
    error: committed ? undefined : t("Some sections could not be saved."),
    sections: results,
  };
}
