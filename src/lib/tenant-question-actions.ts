"use server";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { AiJobKind, Prisma } from "@prisma/client";
import {
  deriveExtractionJobStatus,
  extractQuestions,
  extractionQuestions,
  filterDuplicateQuestions,
  findExtractionQuestion,
  loadAiConfig,
  normalizeExtractionEdit,
  replaceExtractionQuestion,
  scanQuestionKey,
  toExtractedQuestion,
  type ExtractedQuestion,
  type ExtractionOutput,
  type ExtractionPage,
  type ExtractionQuestionEdit,
  type ExtractionTypeHint,
} from "@/lib/ai/extract";
import { MAX_AUDIO_BYTES, transcribeAudio } from "@/lib/ai/voice";
import { recordAudit } from "@/lib/audit";
import { applyExtractedImages } from "@/lib/extraction-images";
import { resolveChapterRef } from "@/lib/generation-placement";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/form-state";
import { PERMISSIONS } from "@/lib/permissions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import { toBuilderItems } from "@/lib/paper-queries";
import type { PaperBuilderItem } from "@/lib/paper-types";
import {
  formText,
  resolveQuestionTaxonomy,
  resolveQuestionType,
  syncQuestionMedia,
} from "@/lib/question-form";
import {
  hasVisibleHtml,
  readDraftFromForm,
  stripHtml,
  type MediaUploadResult,
  validateQuestionDraft,
} from "@/lib/questions";
import {
  defaultQuestionTypeForShape,
  resolveDraftQuestionTypeKey,
  sectionTypesForClassSubject,
} from "@/lib/section-types";
import {
  consumeQuota,
  questionCapacity,
  QUOTA,
  releaseQuota,
} from "@/lib/quota";
import {
  loadExamPaperTargets,
  placeQuestionsInPapers,
  type AddToPapersTarget,
  type PaperTargetsResult,
  type PlaceableQuestion,
  type TargetGroup,
} from "@/lib/paper-targets";
import { storeUpload } from "@/lib/storage";
import { requireWriteAccess } from "@/lib/subscription-access";
import { curriculumClassIds, resolveClassSubjectForWrite } from "@/lib/taxonomy-alias";
import { can, getTenantContext, requireTenant } from "@/lib/tenant";

const AUDIO_TYPES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/m4a",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
]);

export async function createInstitutionQuestion(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionCreate)) {
    return { error: t("You do not have permission to add questions.") };
  }

  const taxonomy = await resolveQuestionTaxonomy(formData);
  if (!taxonomy.ok) return { error: t.text(taxonomy.error) };

  const draft = readDraftFromForm(formData);
  const questionType = await resolveQuestionType(
    formData,
    taxonomy.data.classId,
    taxonomy.data.subjectId,
    draft.type,
  );
  if (!questionType.ok) return { error: t.text(questionType.error) };
  // The chosen type's shape, not the hidden field, decides how it is stored.
  draft.type = questionType.type;
  // The registry key decides the type's layout rules (e.g. unequal columns).
  draft.questionTypeKey = questionType.questionTypeKey;

  const validation = validateQuestionDraft(draft);
  if (!validation.ok) return { error: t.text(validation.error) };

  const capacity = await questionCapacity(tenant.institution.id);
  if (!capacity.ok) return { error: t.text(capacity.error) };

  const fingerprint = buildFingerprint(draft.type, validation.payload);
  const duplicate = fingerprint
    ? await db.question.findFirst({
        where: {
          institutionId: tenant.institution.id,
          deletedAt: null,
          classSubjectId: taxonomy.data.classSubjectId,
          type: draft.type,
          fingerprint,
        },
        select: { id: true },
      })
    : null;
  if (duplicate) {
    return {
      error: t("This question is already in your library."),
      duplicateId: duplicate.id,
    };
  }

  const question = await db.question.create({
    data: {
      institutionId: tenant.institution.id,
      ...taxonomy.data,
      type: draft.type,
      questionTypeKey: questionType.questionTypeKey,
      language: draft.language,
      status: "PUBLISHED",
      marks: validation.marks,
      payload: validation.payload,
      searchText: validation.searchText,
      fingerprint,
      source: draft.source || null,
      createdById: tenant.user.id,
    },
    select: { id: true },
  });
  await syncQuestionMedia(question.id, formData, tenant.institution.id);

  await recordAudit({
    action: "question.created",
    entityType: "Question",
    entityId: question.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { type: draft.type, source: "composer" },
  });

  revalidatePath("/add");
  revalidatePath("/library");
  revalidatePath("/papers");
  redirect("/add?saved=1");
}

export async function uploadInstitutionMedia(
  formData: FormData,
): Promise<MediaUploadResult> {
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) return { ok: false, error: t("Your session expired. Sign in again.") };
  if (
    !can(tenant, PERMISSIONS.questionCreate) &&
    !can(tenant, PERMISSIONS.questionImport)
  ) {
    return { ok: false, error: t("You do not have permission to upload media.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, error: t("Choose an image to upload.") };
  }

  const stored = await storeUpload(file, "questions");
  if (!stored.ok) return { ...stored, error: t.text(stored.error) };

  const asset = await db.mediaAsset.create({
    data: {
      institutionId: tenant.institution.id,
      uploadedById: tenant.user.id,
      key: stored.file.key,
      url: stored.file.url,
      mimeType: stored.file.mimeType,
      size: stored.file.size,
      checksum: stored.file.checksum,
    },
    select: { id: true, url: true, mimeType: true, size: true },
  });

  return { ok: true, media: asset };
}

/** Review editors pass a File straight from the insert-image button. */
export async function uploadInstitutionReviewImage(
  file: File,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const data = new FormData();
  data.append("file", file);
  const result = await uploadInstitutionMedia(data);
  return result.ok
    ? { ok: true, url: result.media.url }
    : { ok: false, error: result.error };
}

export type VoiceActionResult =
  | { ok: true; text: string }
  | { ok: false; error: string };

export async function transcribeVoice(formData: FormData): Promise<VoiceActionResult> {
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) return { ok: false, error: t("Your session expired. Sign in again.") };
  if (!can(tenant, PERMISSIONS.questionCreate)) {
    return { ok: false, error: t("You do not have permission to use voice input.") };
  }

  const file = formData.get("audio");
  if (!(file instanceof File)) {
    return {
      ok: false,
      error: t("No recording was received. Hold the microphone and speak."),
    };
  }
  if (file.size === 0) {
    return { ok: false, error: t("That recording was empty. Try again.") };
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      error: t("That recording is too long. Keep it under two minutes."),
    };
  }

  const mimeType = (file.type || "audio/webm").split(";")[0].trim().toLowerCase();
  if (!AUDIO_TYPES.has(mimeType)) {
    return {
      ok: false,
      error: t("That audio format is not supported. Try recording again."),
    };
  }

  const languageRaw = formText(formData, "language").toUpperCase();
  const language =
    languageRaw === "EN" || languageRaw === "MIXED" || languageRaw === "BN"
      ? (languageRaw as "BN" | "EN" | "MIXED")
      : "BN";

  const quota = await consumeQuota(tenant.institution.id, QUOTA.voice);
  if (!quota.ok) return { ok: false, error: t.text(quota.error) };

  const job = await db.aiJob.create({
    data: {
      institutionId: tenant.institution.id,
      kind: "TRANSCRIBE_AUDIO",
      status: "PROCESSING",
      output: { language },
      createdById: tenant.user.id,
    },
    select: { id: true },
  });

  const result = await transcribeAudio({
    bytes: Buffer.from(await file.arrayBuffer()),
    mimeType,
    language,
  });

  if (!result.ok) {
    await releaseQuota(tenant.institution.id, QUOTA.voice);
    await db.aiJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        provider: result.provider ?? null,
        model: result.model ?? null,
        error: result.error.slice(0, 1000),
      },
    });
    await recordAudit({
      action: "voice.transcription_failed",
      entityType: "AiJob",
      entityId: job.id,
      institutionId: tenant.institution.id,
      actorId: tenant.user.id,
      metadata: { language },
    });
    return { ok: false, error: t.text(result.error) };
  }

  await db.aiJob.update({
    where: { id: job.id },
    data: {
      status: "SUCCEEDED",
      provider: result.provider,
      model: result.model,
      output: { language, text: result.text },
    },
  });
  await recordAudit({
    action: "voice.transcribed",
    entityType: "AiJob",
    entityId: job.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { language, characters: result.text.length },
  });

  return { ok: true, text: result.text };
}

export async function startInstitutionExtraction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return { error: t("You do not have permission to scan question papers.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { error: t.text(write.error) };

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { error: t("Choose an image or PDF of the question paper.") };
  }

  const ai = await loadAiConfig();
  if (!ai.ok) return { error: t.text(ai.error) };

  const stored = await storeUpload(file, "extractions", { allowPdf: true });
  if (!stored.ok) return { error: t.text(stored.error) };

  const quota = await consumeQuota(tenant.institution.id, QUOTA.extraction);
  if (!quota.ok) return { error: t.text(quota.error) };

  const kind: AiJobKind =
    stored.file.mimeType === "application/pdf" ? "EXTRACT_PDF" : "EXTRACT_IMAGE";
  const fallbackName = kind === "EXTRACT_PDF" ? "Scanned paper.pdf" : "Scanned paper";
  const fileName = (file.name.trim() || fallbackName).slice(0, 200);

  const job = await db.aiJob.create({
    data: {
      institutionId: tenant.institution.id,
      kind,
      status: "PROCESSING",
      inputKey: stored.file.key,
      inputUrl: stored.file.url,
      createdById: tenant.user.id,
    },
    select: { id: true },
  });

  const result = await extractQuestions({
    bytes: Buffer.from(await file.arrayBuffer()),
    mimeType: stored.file.mimeType,
    fileName,
  });

  if (!result.ok) {
    await releaseQuota(tenant.institution.id, QUOTA.extraction);
    await db.aiJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        provider: result.provider ?? null,
        model: result.model ?? null,
        error: result.error.slice(0, 1000),
        output: { fileName } satisfies Partial<ExtractionOutput>,
      },
    });
    revalidatePath("/add");
    return { error: t.text(result.error) };
  }

  const questions: ExtractedQuestion[] = result.drafts.map((draft, index) =>
    toExtractedQuestion({ id: `q${index + 1}`, draft }),
  );

  if (questions.length === 0) {
    const error = "No questions were found in that file.";
    await releaseQuota(tenant.institution.id, QUOTA.extraction);
    await db.aiJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        provider: result.provider,
        model: result.model,
        tokensUsed: result.tokensUsed,
        error,
        output: { fileName, questions: [] } satisfies ExtractionOutput,
      },
    });
    revalidatePath("/add");
    return { error: t.text(error) };
  }

  await db.aiJob.update({
    where: { id: job.id },
    data: {
      status: "SUCCEEDED",
      provider: result.provider,
      model: result.model,
      tokensUsed: result.tokensUsed,
      output: { fileName, questions } satisfies ExtractionOutput,
    },
  });

  const valid = questions.filter((question) => question.valid).length;

  await recordAudit({
    action: "question.extracted",
    entityType: "AiJob",
    entityId: job.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { fileName, questions: questions.length, valid, model: result.model },
  });

  revalidatePath("/add");
  redirect(`/add/extractions/${job.id}`);
}

/* ------------------------------------------------------------------ */
/* Multi-page scans                                                    */
/* ------------------------------------------------------------------ */

const MAX_SCAN_PAGES = 20;
const SCAN_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

export type ScanBatchResult =
  | { ok: true; jobId: string }
  | { ok: false; error: string };

export type ScanPageResult =
  | { ok: true; questions: number }
  | { ok: false; error: string };

async function loadScanJob(institutionId: string, jobId: string) {
  return db.aiJob.findFirst({
    where: {
      id: jobId,
      institutionId,
      kind: { in: ["EXTRACT_IMAGE", "EXTRACT_PDF"] },
    },
    select: {
      id: true,
      output: true,
      provider: true,
      model: true,
      tokensUsed: true,
    },
  });
}

function scanPageOutput(
  output: Partial<ExtractionOutput>,
  pages: ExtractionPage[],
): ExtractionOutput {
  return {
    ...output,
    fileName: output.fileName ?? "Scanned paper",
    questions: pages.flatMap((page) => page.questions ?? []),
    pages,
  };
}

/**
 * Starts a batch before anything is uploaded, so one AiJob tracks the whole
 * paper and each page can be read (and resumed) on its own.
 */
export async function createInstitutionScanBatch(input: {
  files: { name: string; mimeType: string; captureImages?: boolean }[];
  captureImages?: boolean;
  classId?: string;
  classSubjectId?: string;
}): Promise<ScanBatchResult> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return { ok: false, error: t("You do not have permission to scan question papers.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const classId = typeof input?.classId === "string" ? input.classId : "";
  const classSubjectId =
    typeof input?.classSubjectId === "string" ? input.classSubjectId : "";
  if (!classId || !classSubjectId) {
    return { ok: false, error: t("Choose the class and subject for these questions.") };
  }
  const resolved = await resolveClassSubjectForWrite(classId, classSubjectId);
  if (!resolved.ok) return { ok: false, error: t.text(resolved.error) };

  const [classRow, subjectRow, types, chapters] = await Promise.all([
    db.class.findUnique({
      where: { id: classId },
      select: { name: true, nameBn: true },
    }),
    db.subject.findUnique({
      where: { id: resolved.link.subjectId },
      select: { name: true, nameBn: true },
    }),
    sectionTypesForClassSubject(classId, resolved.link.subjectId),
    db.chapter.findMany({
      where: { classSubjectId: resolved.link.id },
      orderBy: { order: "asc" },
      select: { id: true, title: true, titleBn: true },
    }),
  ]);
  if (!classRow || !subjectRow) {
    return { ok: false, error: t("That class and subject pairing is not available.") };
  }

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
  const defaultCapture = input?.captureImages === true;
  for (const file of files) {
    if (!file || typeof file.name !== "string" || !SCAN_MIME_TYPES.has(file.mimeType)) {
      return {
        ok: false,
        error: t("Upload a PNG, JPEG, WebP, GIF or PDF file."),
      };
    }
    const pageCapture = file.captureImages ?? defaultCapture;
    if (pageCapture && file.mimeType === "application/pdf") {
      return {
        ok: false,
        error: t(
          "Have image needs a photo of each page, not a PDF. Remove the PDF pages or turn off Have image.",
        ),
      };
    }
  }

  const pages: ExtractionPage[] = files.map((file, index) => {
    const pageCapture = file.captureImages ?? defaultCapture;
    return {
      index,
      fileName: (file.name.trim() || `Page ${index + 1}`).slice(0, 200),
      mimeType: file.mimeType,
      captureImages: pageCapture,
      status: "queued",
    };
  });
  const anyCaptureImages = pages.some((page) => page.captureImages === true);
  const kind: AiJobKind =
    pages.length === 1 && pages[0].mimeType === "application/pdf"
      ? "EXTRACT_PDF"
      : "EXTRACT_IMAGE";

  const job = await db.aiJob.create({
    data: {
      institutionId: tenant.institution.id,
      kind,
      status: "PROCESSING",
      createdById: tenant.user.id,
      output: {
        fileName:
          pages.length === 1
            ? pages[0].fileName
            : `${pages.length} scanned pages`,
        questions: [],
        pages,
        classId,
        classSubjectId,
        className: classRow.nameBn || classRow.name,
        subjectName: subjectRow.nameBn || subjectRow.name,
        types: types.map((type) => ({
          key: type.key,
          label: type.label,
          labelBn: type.labelBn,
          instruction: type.instruction,
          instructionBn: type.instructionBn,
          shape: type.shape,
        })),
        chapters,
        ...(anyCaptureImages ? { imageCapture: true } : {}),
      } as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });

  revalidatePath("/add");
  return { ok: true, jobId: job.id };
}

/** Stores one page of a batch; uploads stay separate so pages never share a request limit. */
export async function uploadInstitutionScanPage(
  jobId: string,
  index: number,
  formData: FormData,
): Promise<ScanPageResult> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return { ok: false, error: t("You do not have permission to scan question papers.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const job = await loadScanJob(tenant.institution.id, jobId);
  if (!job) return { ok: false, error: t("That scan could not be found.") };

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  const pages = Array.isArray(output.pages) ? [...output.pages] : [];
  const page = Number.isInteger(index) ? pages[index] : undefined;
  if (!page) return { ok: false, error: t("That page is not part of this scan.") };
  if (page.questions && page.questions.length > 0) {
    return { ok: true, questions: page.questions.length };
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, error: t("Choose an image or PDF of the question paper.") };
  }
  const pageCapture = page.captureImages ?? output.imageCapture === true;
  if (pageCapture && file.type === "application/pdf") {
    return {
      ok: false,
      error: t(
        "Have image needs a photo of each page, not a PDF. Remove the PDF pages or turn off Have image.",
      ),
    };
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
      output: scanPageOutput(output, pages) as unknown as Prisma.InputJsonValue,
    },
  });

  revalidatePath(`/add/extractions/${job.id}`);
  return { ok: true, questions: 0 };
}

/**
 * Reads one uploaded page and charges one scan. A provider error or an empty
 * page refunds that scan and can be retried without touching the other pages.
 */
export async function readInstitutionScanPage(
  jobId: string,
  index: number,
): Promise<ScanPageResult> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return { ok: false, error: t("You do not have permission to scan question papers.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const job = await loadScanJob(tenant.institution.id, jobId);
  if (!job) return { ok: false, error: t("That scan could not be found.") };

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  const pages = Array.isArray(output.pages) ? [...output.pages] : [];
  const page = Number.isInteger(index) ? pages[index] : undefined;
  if (!page) return { ok: false, error: t("That page is not part of this scan.") };
  if (page.status === "done") {
    return { ok: true, questions: page.questions?.length ?? 0 };
  }
  if (!page.key) {
    return { ok: false, error: t("Upload this page before reading it.") };
  }
  if (!page.key.startsWith("uploads/extractions/") || page.key.includes("..")) {
    return { ok: false, error: t("That page could not be read.") };
  }

  const scanScope = {
    classId: output.classId ?? undefined,
  };
  const quota = await consumeQuota(
    tenant.institution.id,
    QUOTA.extraction,
    1,
    new Date(),
    scanScope,
  );
  if (!quota.ok) return { ok: false, error: t.text(quota.error) };

  async function fail(error: string, release: boolean): Promise<ScanPageResult> {
    if (release) {
      await releaseQuota(
        tenant.institution.id,
        QUOTA.extraction,
        1,
        new Date(),
        scanScope,
      );
    }
    const failedPages = pages.map((row, rowIndex) =>
      rowIndex === index
        ? {
            ...row,
            status: "failed" as const,
            error: error.slice(0, 500),
            questions: [],
          }
        : row,
    );
    await db.aiJob.update({
      where: { id: job!.id },
      data: {
        status: deriveExtractionJobStatus(failedPages),
        output: scanPageOutput(output, failedPages) as unknown as Prisma.InputJsonValue,
      },
    });
    revalidatePath(`/add/extractions/${job!.id}`);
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

  // A question can start at the foot of one page and finish on the next, so a
  // multi-page batch hands the next page to the model as context.
  const batched = pages.length > 1;
  const nextPage = batched ? pages[index + 1] : undefined;
  let nextImage: { bytes: Buffer; mimeType: string; fileName: string } | null =
    null;
  if (
    nextPage?.key &&
    nextPage.mimeType.startsWith("image/") &&
    nextPage.key.startsWith("uploads/extractions/") &&
    !nextPage.key.includes("..")
  ) {
    try {
      nextImage = {
        bytes: await readFile(
          path.join(process.cwd(), "public", ...nextPage.key.split("/")),
        ),
        mimeType: nextPage.mimeType,
        fileName: nextPage.fileName,
      };
    } catch {
      nextImage = null;
    }
  }
  const previousQuestions = pages[index - 1]?.questions ?? [];
  const previousQuestion =
    previousQuestions[previousQuestions.length - 1]?.preview;

  const capture = page.captureImages ?? output.imageCapture === true;
  const result = await extractQuestions(
    {
      bytes,
      mimeType: page.mimeType,
      fileName: page.fileName,
    },
    {
      captureImages: capture,
      context: {
        className: output.className ?? null,
        subjectName: output.subjectName ?? null,
        types: output.types ?? [],
        chapters: output.chapters ?? [],
      },
      ...(batched
        ? {
            page: {
              pageNumber: index + 1,
              pageCount: pages.length,
              hasNextPage: nextImage !== null,
              previousQuestion,
            },
            nextPage: nextImage,
          }
        : {}),
    },
  );
  if (!result.ok) return fail(result.error, true);
  if (result.drafts.length === 0) {
    // A later page can hold only the tail of a question already read from the
    // page before it; that is a finished page, not a failed one.
    if (batched && index > 0) {
      const emptyPages: ExtractionPage[] = pages.map((row, rowIndex) =>
        rowIndex === index
          ? {
              ...row,
              status: "done",
              questions: [],
              provider: result.provider,
              model: result.model,
              tokensUsed: result.tokensUsed,
            }
          : row,
      );
      await db.aiJob.update({
        where: { id: job.id },
        data: {
          status: deriveExtractionJobStatus(emptyPages),
          output: scanPageOutput(output, emptyPages) as unknown as Prisma.InputJsonValue,
        },
      });
      revalidatePath(`/add/extractions/${job.id}`);
      revalidatePath("/add");
      return { ok: true, questions: 0 };
    }
    return fail("No questions were found on that page.", true);
  }

  const drafts = capture
    ? (
        await applyExtractedImages(
          result.drafts,
          { bytes, mimeType: page.mimeType },
          {
            institutionId: tenant.institution.id,
            uploadedById: tenant.user.id,
          },
        )
      ).drafts
    : result.drafts;

  const chapters = Array.isArray(output.chapters) ? output.chapters : [];
  const readQuestions: ExtractedQuestion[] = drafts.map((draft, draftIndex) =>
    toExtractedQuestion({
      id: `p${index + 1}q${draftIndex + 1}`,
      draft,
      chapterId: resolveChapterRef(chapters, draft.chapterRef),
    }),
  );
  // The model can see the next page while finishing a cut-off question, and can
  // repeat it on the page that owns it. Keep the first stored copy only.
  const seen = new Set<string>();
  for (const storedPage of pages) {
    for (const stored of storedPage.questions ?? []) {
      const key = scanQuestionKey(stored);
      if (key) seen.add(key);
    }
  }
  const questions = filterDuplicateQuestions(
    readQuestions,
    seen,
    `p${index + 1}q`,
  );

  const donePages: ExtractionPage[] = pages.map((row, rowIndex) => {
    if (rowIndex !== index) return row;
    const next: ExtractionPage = {
      ...row,
      status: "done",
      questions,
      provider: result.provider,
      model: result.model,
      tokensUsed: result.tokensUsed,
    };
    // A page that failed once and was read again is no longer failed.
    delete next.error;
    return next;
  });

  await db.aiJob.update({
    where: { id: job.id },
    data: {
      status: deriveExtractionJobStatus(donePages),
      provider: job.provider ?? result.provider,
      model: job.model ?? result.model,
      tokensUsed: (job.tokensUsed ?? 0) + (result.tokensUsed ?? 0),
      output: scanPageOutput(output, donePages) as unknown as Prisma.InputJsonValue,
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
      questions: questions.length,
      valid: questions.filter((question) => question.valid).length,
      model: result.model,
    },
  });

  revalidatePath(`/add/extractions/${job.id}`);
  revalidatePath("/add");
  return { ok: true, questions: questions.length };
}

/**
 * Resolves the chapter and lesson each scanned question is filed under. Only
 * chapters of this class+subject are accepted, and only lessons of those
 * chapters; anything else falls back to "No chapter".
 */
async function resolveExtractionPlacements({
  classSubjectId,
  questions,
  placements,
}: {
  classSubjectId: string;
  questions: ExtractedQuestion[];
  placements?: ExtractionPlacementInput;
}): Promise<Map<string, { chapterId: string; lessonId: string | null }>> {
  const wanted = new Map<string, { chapterId: string; lessonId: string }>();
  for (const question of questions) {
    const entry = placements?.[question.id];
    const chapterId = (
      entry ? (entry.chapterId ?? "") : (question.chapterId ?? "")
    ).trim();
    if (!chapterId) continue;
    const lessonId = (
      entry ? (entry.lessonId ?? "") : (question.lessonId ?? "")
    ).trim();
    wanted.set(question.id, { chapterId, lessonId });
  }

  const chapterIds = [...new Set([...wanted.values()].map((row) => row.chapterId))];
  const chapters = chapterIds.length
    ? await db.chapter.findMany({
        where: { id: { in: chapterIds }, classSubjectId },
        select: {
          id: true,
          lessons: { select: { id: true } },
        },
      })
    : [];
  const lessonsByChapter = new Map(
    chapters.map((chapter) => [
      chapter.id,
      new Set(chapter.lessons.map((lesson) => lesson.id)),
    ]),
  );

  const resolved = new Map<string, { chapterId: string; lessonId: string | null }>();
  for (const [questionId, row] of wanted) {
    const lessons = lessonsByChapter.get(row.chapterId);
    if (!lessons) continue;
    resolved.set(questionId, {
      chapterId: row.chapterId,
      lessonId: lessons.has(row.lessonId) ? row.lessonId : null,
    });
  }
  return resolved;
}

export async function commitInstitutionExtraction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return { error: t("You do not have permission to add scanned questions.") };
  }

  const jobId = formText(formData, "jobId");
  if (!jobId) return { error: t("Extraction is missing.") };

  const job = await db.aiJob.findFirst({
    where: {
      id: jobId,
      institutionId: tenant.institution.id,
      kind: { in: ["EXTRACT_IMAGE", "EXTRACT_PDF"] },
    },
    select: { id: true, output: true },
  });
  if (!job) return { error: t("That extraction could not be found.") };

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  const allQuestions = extractionQuestions(output);
  if (allQuestions.length === 0) {
    return { error: t("This extraction has no questions to add.") };
  }
  if (output.committedAt) {
    return { error: t("These questions have already been added to your library.") };
  }

  const selected = new Set(
    formData
      .getAll("selected")
      .filter((value): value is string => typeof value === "string"),
  );
  const chosen = allQuestions.filter(
    (question) => question.valid && !question.questionId && selected.has(question.id),
  );
  if (chosen.length === 0) {
    return { error: t("Select at least one ready question to add.") };
  }

  const classId = formText(formData, "classId");
  const classSubjectId = formText(formData, "classSubjectId");
  const chapterId = formText(formData, "chapterId");
  const lessonId = formText(formData, "lessonId");

  if (!classId || !classSubjectId) {
    return { error: t("Choose the class and subject for these questions.") };
  }

  const resolved = await resolveClassSubjectForWrite(classId, classSubjectId);
  if (!resolved.ok) return { error: t.text(resolved.error) };
  const link = resolved.link;

  if (chapterId) {
    const chapter = await db.chapter.findFirst({
      where: { id: chapterId, classSubjectId },
      select: { id: true },
    });
    if (!chapter) {
      return { error: t("That chapter does not belong to the chosen subject.") };
    }
  }

  if (lessonId) {
    if (!chapterId) return { error: t("Choose a chapter before the lesson.") };
    const lesson = await db.lesson.findFirst({
      where: { id: lessonId, chapterId },
      select: { id: true },
    });
    if (!lesson) {
      return { error: t("That lesson does not belong to the chosen chapter.") };
    }
  }

  const capacity = await questionCapacity(tenant.institution.id, chosen.length);
  if (!capacity.ok) return { error: t.text(capacity.error) };

  const existing = await db.question.findMany({
    where: {
      institutionId: tenant.institution.id,
      classSubjectId,
      deletedAt: null,
    },
    select: { type: true, fingerprint: true },
  });
  const taken = new Set(
    existing
      .filter((row) => row.fingerprint)
      .map((row) => `${row.type}:${row.fingerprint}`),
  );

  const [mcqType, cqType, registeredTypes] = await Promise.all([
    defaultQuestionTypeForShape(link.classId, link.subjectId, "mcq"),
    defaultQuestionTypeForShape(link.classId, link.subjectId, "parts"),
    sectionTypesForClassSubject(link.classId, link.subjectId),
  ]);

  const placementInput: ExtractionPlacementInput = {};
  for (const item of chosen) {
    placementInput[item.id] = {
      chapterId: formText(formData, `placement.${item.id}.chapterId`) || chapterId,
      lessonId: formText(formData, `placement.${item.id}.lessonId`) || lessonId,
    };
  }
  const placements = await resolveExtractionPlacements({
    classSubjectId,
    questions: chosen,
    placements: placementInput,
  });

  const created = new Map<string, string>();
  let skipped = 0;

  for (let index = 0; index < chosen.length; index += 25) {
    const chunk = chosen.slice(index, index + 25);

    await db.$transaction(
      async (tx) => {
        for (const item of chunk) {
          const validation = validateQuestionDraft(item.draft);
          if (!validation.ok) {
            skipped += 1;
            continue;
          }

          const fingerprint = buildFingerprint(item.draft.type, validation.payload);
          const key = `${item.draft.type}:${fingerprint}`;
          if (fingerprint && taken.has(key)) {
            skipped += 1;
            continue;
          }
          if (fingerprint) taken.add(key);

          const question = await tx.question.create({
            data: {
              institutionId: tenant.institution.id,
              classId: link.classId,
              classSubjectId,
              subjectId: link.subjectId,
              chapterId: placements.get(item.id)?.chapterId ?? null,
              lessonId: placements.get(item.id)?.lessonId ?? null,
              type: item.draft.type,
              questionTypeKey: resolveDraftQuestionTypeKey(
                item.draft,
                registeredTypes,
                item.draft.type === "MCQ" ? mcqType : cqType,
              ),
              language: item.draft.language,
              status: "PUBLISHED",
              marks: validation.marks,
              payload: validation.payload,
              searchText: validation.searchText,
              fingerprint,
              source: (
                item.draft.source || `Scanned from ${output.fileName ?? "a photo"}`
              ).slice(0, 200),
              createdById: tenant.user.id,
            },
            select: { id: true },
          });

          created.set(item.id, question.id);
        }
      },
      { timeout: 30_000 },
    );
  }

  if (created.size === 0) {
    return {
      error:
        skipped > 0
          ? t("Every selected question is already in your library.")
          : t("Nothing could be added."),
    };
  }

  const withId = (question: ExtractedQuestion): ExtractedQuestion => {
    const questionId = created.get(question.id);
    if (!questionId) return question;
    const spot = placements.get(question.id);
    return {
      ...question,
      questionId,
      unlisted: false,
      chapterId: spot?.chapterId ?? question.chapterId ?? null,
      lessonId: spot?.lessonId ?? question.lessonId ?? null,
    };
  };
  const nextOutput: ExtractionOutput = {
    ...output,
    fileName: output.fileName ?? "Scanned paper",
    questions: allQuestions.map(withId),
    ...(Array.isArray(output.pages)
      ? {
          pages: output.pages.map((page) => ({
            ...page,
            questions: (page.questions ?? []).map(withId),
          })),
        }
      : {}),
    committedAt: new Date().toISOString(),
    imported: created.size,
    skipped,
  };

  await db.aiJob.update({
    where: { id: job.id },
    data: { output: nextOutput as unknown as Prisma.InputJsonValue },
  });

  await recordAudit({
    action: "question.extraction_committed",
    entityType: "AiJob",
    entityId: job.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      imported: created.size,
      skipped,
      classSubjectId,
      chapterId: chapterId || null,
    },
  });

  revalidatePath("/add");
  revalidatePath("/library");
  revalidatePath("/papers");
  redirect(`/add/extractions/${job.id}?committed=${created.size}`);
}

/** Records the answer the reviewer marked on a card the AI could not complete. */
export async function setInstitutionExtractionAnswer(
  jobId: string,
  questionId: string,
  correctIndex: number,
): Promise<ActionState> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return { error: t("You do not have permission to add scanned questions.") };
  }

  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
    return { error: t("Choose one of the answer options.") };
  }

  const job = await db.aiJob.findFirst({
    where: {
      id: jobId,
      institutionId: tenant.institution.id,
      kind: { in: ["EXTRACT_IMAGE", "EXTRACT_PDF"] },
    },
    select: { id: true, output: true },
  });
  if (!job) return { error: t("That extraction could not be found.") };

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  if (output.committedAt) {
    return { error: t("These questions have already been added to your library.") };
  }

  const found = findExtractionQuestion(output, questionId);
  if (!found) return { error: t("That question is no longer in this extraction.") };
  const target = found.question;
  if (target.questionId) return { error: t("That question has already been added.") };
  if (target.draft.type !== "MCQ") {
    return { error: t("Only multiple-choice questions need a marked answer.") };
  }
  if (!target.draft.options[correctIndex]?.trim()) {
    return {
      error: t("Option {letter} is empty, so it cannot be the answer.", {
        letter: "ABCD"[correctIndex],
      }),
    };
  }

  const updated = toExtractedQuestion({
    id: target.id,
    draft: { ...target.draft, correctIndex },
    questionId: target.questionId,
    chapterId: target.chapterId ?? null,
    lessonId: target.lessonId ?? null,
  });

  const nextOutput = replaceExtractionQuestion(output, updated);

  await db.aiJob.update({
    where: { id: job.id },
    data: { output: nextOutput as unknown as Prisma.InputJsonValue },
  });

  revalidatePath(`/add/extractions/${job.id}`);
  return {};
}

/** Saves a reviewer's repair of an extracted CQ's stem, parts and marks. */
export async function setInstitutionExtractionQuestion(
  jobId: string,
  questionId: string,
  edit: ExtractionQuestionEdit,
): Promise<ActionState> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return { error: t("You do not have permission to add scanned questions.") };
  }

  const job = await db.aiJob.findFirst({
    where: {
      id: jobId,
      institutionId: tenant.institution.id,
      kind: { in: ["EXTRACT_IMAGE", "EXTRACT_PDF"] },
    },
    select: { id: true, output: true },
  });
  if (!job) return { error: t("That extraction could not be found.") };

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  if (output.committedAt) {
    return { error: t("These questions have already been added to your library.") };
  }

  const found = findExtractionQuestion(output, questionId);
  if (!found) return { error: t("That question is no longer in this extraction.") };
  const target = found.question;
  if (target.questionId) return { error: t("That question has already been added.") };

  const normalized = normalizeExtractionEdit(edit);
  // Grid, table, story and written types print no stem: their whole question
  // lives in the layout or in part "a", so an empty stem is not an error there.
  const hasBody =
    normalized.parts.length > 0 ||
    Boolean(normalized.matchingColumns) ||
    Boolean(normalized.tableCompletion) ||
    Boolean(normalized.sentenceOrder) ||
    Boolean(stripHtml(normalized.passage ?? "").trim()) ||
    (normalized.gapAnswers ?? []).some((answer) => Boolean(stripHtml(answer).trim()));
  if (!hasVisibleHtml(normalized.stem) && !hasBody) {
    return { error: t("The question text is required.") };
  }
  if (target.draft.type === "MCQ" && !Array.isArray(edit.options)) {
    return { error: t("Only multiple-choice options can be edited here.") };
  }

  const draft =
    target.draft.type === "MCQ"
      ? {
          ...target.draft,
          stem: normalized.stem,
          ...(normalized.questionTypeKey !== undefined
            ? { questionTypeKey: normalized.questionTypeKey }
            : {}),
          ...(normalized.marks !== null ? { marks: normalized.marks } : {}),
          options: normalized.options ?? target.draft.options,
          correctIndex: normalized.correctIndex ?? target.draft.correctIndex,
          ...(normalized.statements !== undefined
            ? { statements: normalized.statements }
            : {}),
          ...(normalized.statementPrompt !== undefined
            ? { statementPrompt: normalized.statementPrompt }
            : {}),
          ...(normalized.stimulusMcqs !== undefined
            ? { stimulusMcqs: normalized.stimulusMcqs }
            : {}),
        }
      : { ...target.draft, ...normalized };

  const updated = toExtractedQuestion({
    id: target.id,
    draft,
    questionId: target.questionId,
    chapterId: target.chapterId ?? null,
    lessonId: target.lessonId ?? null,
  });

  const nextOutput = replaceExtractionQuestion(output, updated);

  await db.aiJob.update({
    where: { id: job.id },
    data: { output: nextOutput as unknown as Prisma.InputJsonValue },
  });

  revalidatePath(`/add/extractions/${job.id}`);
  return {};
}

/* ------------------------------------------------------------------ */
/* Scanned questions straight into papers                              */
/* ------------------------------------------------------------------ */

export type ExtractionPapersInput = {
  jobId: string;
  questionIds: string[];
  classId: string;
  classSubjectId: string;
  targets: AddToPapersTarget[];
  /** False keeps the new questions out of My Library. */
  addToLibrary: boolean;
  /** The chapter each scanned question is filed under, when the reviewer set one. */
  placements?: ExtractionPlacementInput;
};

/** A reviewer's per-question chapter/lesson choice, keyed by extraction id. */
export type ExtractionPlacementInput = Record<
  string,
  { chapterId?: string | null; lessonId?: string | null }
>;

export type ExtractionPapersSuccess = {
  ok: true;
  added: number;
  skipped: number;
  papers: import("@/lib/paper-targets").AddedPaper[];
  skippedGroups: import("@/lib/paper-targets").SkippedGroup[];
  savedToLibrary: boolean;
  imported: number;
};

export type ExtractionPapersResult =
  | ExtractionPapersSuccess
  | { ok: false; error: string };

/** Loads the exam → group targets for the picked questions of a scan. */
export async function loadExtractionPaperTargets(input: {
  jobId: string;
  questionIds: string[];
  classId: string;
  classSubjectId: string;
}): Promise<PaperTargetsResult> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return { ok: false, error: t("You do not have permission to add scanned questions.") };
  }

  const job = await loadScanJob(tenant.institution.id, input.jobId);
  if (!job) return { ok: false, error: t("That scan could not be found.") };

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  const wanted = new Set(input.questionIds ?? []);
  const chosen = extractionQuestions(output).filter(
    (question) => question.valid && wanted.has(question.id),
  );
  if (chosen.length === 0) {
    return { ok: false, error: t("Select at least one ready question to add.") };
  }

  const resolved = await resolveClassSubjectForWrite(
    input.classId,
    input.classSubjectId,
  );
  if (!resolved.ok) return { ok: false, error: t.text(resolved.error) };
  const link = resolved.link;

  const klass =
    (await db.class.findUnique({
      where: { id: input.classId },
      select: { id: true, name: true },
    })) ??
    (await db.class.findUnique({
      where: { id: link.classId },
      select: { id: true, name: true },
    }));
  const subject = await db.subject.findUnique({
    where: { id: link.subjectId },
    select: { id: true, name: true },
  });
  if (!klass || !subject) {
    return { ok: false, error: t("That class or subject is unavailable.") };
  }

  const groups = new Map<string, TargetGroup>();
  for (const question of chosen) {
    const key = `${klass.id}:${subject.id}:${question.draft.type}`;
    const entry = {
      id: question.id,
      excerpt: question.preview.slice(0, 120),
      marks: question.draft.marks ?? 1,
    };
    const group = groups.get(key);
    if (group) {
      group.questions.push(entry);
    } else {
      groups.set(key, {
        key,
        classId: klass.id,
        className: klass.name,
        subjectId: subject.id,
        subjectName: subject.name,
        type: question.draft.type,
        questions: [entry],
      });
    }
  }

  const exams = await loadExamPaperTargets({
    tenant,
    classIds: [klass.id],
    subjectIds: [subject.id],
    questionIds: [],
  });

  return { ok: true, groups: Array.from(groups.values()), exams };
}

/** Saves the picked drafts as questions and appends them to the chosen papers. */
export async function addExtractionQuestionsToPapers(
  input: ExtractionPapersInput,
): Promise<ExtractionPapersResult> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return { ok: false, error: t("You do not have permission to add scanned questions.") };
  }
  if (!can(tenant, PERMISSIONS.paperCreate) && !can(tenant, PERMISSIONS.paperUpdate)) {
    return { ok: false, error: t("You do not have permission to add questions to papers.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const job = await loadScanJob(tenant.institution.id, input.jobId);
  if (!job) return { ok: false, error: t("That scan could not be found.") };

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  const wanted = new Set(input.questionIds ?? []);
  const chosen = extractionQuestions(output).filter(
    (question) => question.valid && !question.questionId && wanted.has(question.id),
  );
  if (chosen.length === 0) {
    return { ok: false, error: t("Select at least one ready question to add.") };
  }

  const resolved = await resolveClassSubjectForWrite(
    input.classId,
    input.classSubjectId,
  );
  if (!resolved.ok) return { ok: false, error: t.text(resolved.error) };
  const link = resolved.link;

  const klass =
    (await db.class.findUnique({
      where: { id: input.classId },
      select: { id: true, name: true },
    })) ??
    (await db.class.findUnique({
      where: { id: link.classId },
      select: { id: true, name: true },
    }));
  const subject = await db.subject.findUnique({
    where: { id: link.subjectId },
    select: { id: true, name: true },
  });
  if (!klass || !subject) {
    return { ok: false, error: t("That class or subject is unavailable.") };
  }

  const capacity = await questionCapacity(tenant.institution.id, chosen.length);
  if (!capacity.ok) return { ok: false, error: t.text(capacity.error) };

  const existing = await db.question.findMany({
    where: {
      institutionId: tenant.institution.id,
      classSubjectId: input.classSubjectId,
      deletedAt: null,
    },
    select: {
      id: true,
      type: true,
      fingerprint: true,
      unlisted: true,
      classId: true,
      subjectId: true,
      classSubjectId: true,
      chapterId: true,
      lessonId: true,
      language: true,
      marks: true,
      payload: true,
      source: true,
      version: true,
      institutionId: true,
      createdById: true,
    },
  });
  const byFingerprint = new Map<string, (typeof existing)[number]>();
  for (const row of existing) {
    if (row.fingerprint) byFingerprint.set(`${row.type}:${row.fingerprint}`, row);
  }

  const [mcqType, cqType, registeredTypes] = await Promise.all([
    defaultQuestionTypeForShape(link.classId, link.subjectId, "mcq"),
    defaultQuestionTypeForShape(link.classId, link.subjectId, "parts"),
    sectionTypesForClassSubject(link.classId, link.subjectId),
  ]);

  const placements = await resolveExtractionPlacements({
    classSubjectId: input.classSubjectId,
    questions: chosen,
    placements: input.placements,
  });

  const placed: PlaceableQuestion[] = [];
  const resolvedIds = new Map<string, string>();
  let imported = 0;
  let skipped = 0;

  for (let index = 0; index < chosen.length; index += 25) {
    const chunk = chosen.slice(index, index + 25);

    await db.$transaction(
      async (tx) => {
        for (const item of chunk) {
          const validation = validateQuestionDraft(item.draft);
          if (!validation.ok) {
            skipped += 1;
            continue;
          }

          const fingerprint = buildFingerprint(item.draft.type, validation.payload);
          const key = `${item.draft.type}:${fingerprint}`;
          const duplicate = fingerprint ? byFingerprint.get(key) : undefined;
          if (duplicate) {
            // Scanning the same paper twice: reuse the stored row, and reveal
            // it when this time it is meant for the library.
            if (input.addToLibrary && duplicate.unlisted) {
              await tx.question.update({
                where: { id: duplicate.id },
                data: { unlisted: false },
              });
              duplicate.unlisted = false;
            }
            resolvedIds.set(item.id, duplicate.id);
            placed.push({
              ...duplicate,
              className: klass.name,
              subjectName: subject.name,
            });
            skipped += 1;
            continue;
          }

          const question = await tx.question.create({
            data: {
              institutionId: tenant.institution.id,
              classId: link.classId,
              classSubjectId: input.classSubjectId,
              subjectId: link.subjectId,
              chapterId: placements.get(item.id)?.chapterId ?? null,
              lessonId: placements.get(item.id)?.lessonId ?? null,
              type: item.draft.type,
              questionTypeKey: resolveDraftQuestionTypeKey(
                item.draft,
                registeredTypes,
                item.draft.type === "MCQ" ? mcqType : cqType,
              ),
              language: item.draft.language,
              status: "PUBLISHED",
              marks: validation.marks,
              payload: validation.payload,
              searchText: validation.searchText,
              fingerprint,
              source: (
                item.draft.source || `Scanned from ${output.fileName ?? "a photo"}`
              ).slice(0, 200),
              unlisted: !input.addToLibrary,
              createdById: tenant.user.id,
            },
            select: {
              id: true,
              type: true,
              fingerprint: true,
              unlisted: true,
              classId: true,
              subjectId: true,
              classSubjectId: true,
              chapterId: true,
              lessonId: true,
              language: true,
              marks: true,
              payload: true,
              source: true,
              version: true,
              institutionId: true,
              createdById: true,
            },
          });
          if (fingerprint) byFingerprint.set(key, question);
          resolvedIds.set(item.id, question.id);
          placed.push({
            ...question,
            className: klass.name,
            subjectName: subject.name,
          });
          imported += 1;
        }
      },
      { timeout: 30_000 },
    );
  }

  if (placed.length === 0) {
    return {
      ok: false,
      error:
        skipped > 0
          ? t("These questions are already in your library.")
          : t("Nothing could be added."),
    };
  }

  const outcome = await placeQuestionsInPapers({
    tenant,
    questions: placed,
    targets: input.targets ?? [],
    hintClass: { id: klass.id, name: klass.name },
    hintGroup: await curriculumClassIds(klass.id),
    surface: "scan",
  });
  if (!outcome.ok) return outcome;

  // Stamp the question ids (and visibility) back so the review stops offering them.
  const allQuestions = extractionQuestions(output);
  const withId = (question: ExtractedQuestion): ExtractedQuestion => {
    const questionId = resolvedIds.get(question.id);
    return questionId
      ? {
          ...question,
          questionId,
          savedToPaper: true,
          unlisted: !input.addToLibrary,
        }
      : question;
  };
  const nextOutput: ExtractionOutput = {
    ...output,
    fileName: output.fileName ?? "Scanned paper",
    questions: allQuestions.map(withId),
    ...(Array.isArray(output.pages)
      ? {
          pages: output.pages.map((page) => ({
            ...page,
            questions: (page.questions ?? []).map(withId),
          })),
        }
      : {}),
  };

  await db.aiJob.update({
    where: { id: job.id },
    data: { output: nextOutput as unknown as Prisma.InputJsonValue },
  });

  revalidatePath("/library");
  revalidatePath("/papers");
  revalidatePath("/exams");
  revalidatePath(`/add/extractions/${job.id}`);

  return { ...outcome, savedToLibrary: input.addToLibrary, imported };
}

export async function loadInstitutionExtractionForBuilder(jobId: string): Promise<
  | {
      ok: true;
      jobId: string;
      fileName: string;
      questions: ExtractedQuestion[];
      types: ExtractionTypeHint[];
      typeLabels: Record<string, string>;
    }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.questionImport)) {
    return { ok: false, error: t("You do not have permission to add scanned questions.") };
  }
  const job = await loadScanJob(tenant.institution.id, jobId);
  if (!job) return { ok: false, error: t("That scan could not be found.") };
  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  const types = Array.isArray(output.types) ? output.types : [];
  const typeLabels = Object.fromEntries(
    types.map((type) => [type.key, type.labelBn || type.label]),
  );
  return {
    ok: true,
    jobId: job.id,
    fileName: output.fileName ?? t("Scanned paper"),
    questions: extractionQuestions(output),
    types,
    typeLabels,
  };
}

export async function addScanQuestionsToCurrentPaper(input: {
  paperId: string;
  jobId: string;
  classId: string;
  classSubjectId: string;
  questionIds: string[];
  placements?: Record<string, { chapterId: string; lessonId: string }>;
  addToLibrary: boolean;
}): Promise<
  | { ok: true; added: number; items: PaperBuilderItem[] }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();

  const existingPaper = await db.paper.findFirst({
    where: {
      id: input.paperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: { id: true, classId: true, subjectId: true },
  });
  if (!existingPaper) {
    return { ok: false, error: t("That paper is unavailable.") };
  }

  const resolved = await resolveClassSubjectForWrite(
    input.classId,
    input.classSubjectId,
  );
  const targetClassIds = Array.from(
    new Set([
      existingPaper.classId,
      input.classId,
      ...(resolved.ok ? [resolved.link.classId] : []),
    ]),
  );
  const targetSubjectIds = Array.from(
    new Set([
      existingPaper.subjectId,
      ...(resolved.ok ? [resolved.link.subjectId] : []),
    ]),
  );
  const targets: AddToPapersTarget[] = [];
  for (const cid of targetClassIds) {
    for (const sid of targetSubjectIds) {
      targets.push({ key: `${cid}:${sid}:MCQ`, paperId: existingPaper.id });
      targets.push({ key: `${cid}:${sid}:CQ`, paperId: existingPaper.id });
    }
  }

  const result = await addExtractionQuestionsToPapers({
    jobId: input.jobId,
    classId: input.classId,
    classSubjectId: input.classSubjectId,
    questionIds: input.questionIds,
    placements: input.placements,
    addToLibrary: input.addToLibrary,
    targets,
  });
  if (!result.ok) return result;
  if (result.added === 0) {
    return { ok: false, error: t("Nothing could be added.") };
  }

  const paper = await db.paper.findFirst({
    where: {
      id: input.paperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      items: {
        orderBy: { position: "asc" },
        select: {
          questionId: true,
          marks: true,
          snapshot: true,
          sectionId: true,
          question: {
            select: {
              id: true,
              deletedAt: true,
              type: true,
              language: true,
              marks: true,
              payload: true,
              fingerprint: true,
              source: true,
              sourceType: true,
              questionTypeKey: true,
              version: true,
              classId: true,
              subjectId: true,
              classSubjectId: true,
              chapterId: true,
              lessonId: true,
              institutionId: true,
              createdById: true,
            },
          },
        },
      },
    },
  });
  if (!paper) return { ok: false, error: t("That paper is unavailable.") };

  revalidatePath(`/papers/${input.paperId}/edit`);
  return {
    ok: true,
    added: result.added,
    items: toBuilderItems(paper.items),
  };
}
