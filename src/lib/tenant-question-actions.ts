"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { AiJobKind, Prisma } from "@prisma/client";
import {
  extractQuestions,
  loadAiConfig,
  normalizeExtractionEdit,
  toExtractedQuestion,
  type ExtractedQuestion,
  type ExtractionOutput,
  type ExtractionQuestionEdit,
} from "@/lib/ai/extract";
import { MAX_AUDIO_BYTES, transcribeAudio } from "@/lib/ai/voice";
import { recordAudit } from "@/lib/audit";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/form-state";
import { PERMISSIONS } from "@/lib/permissions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import {
  formText,
  resolveQuestionTaxonomy,
  syncQuestionMedia,
} from "@/lib/question-form";
import {
  readDraftFromForm,
  type MediaUploadResult,
  validateQuestionDraft,
} from "@/lib/questions";
import {
  consumeQuota,
  questionCapacity,
  QUOTA,
  releaseQuota,
} from "@/lib/quota";
import { storeUpload } from "@/lib/storage";
import { requireWriteAccess } from "@/lib/subscription-access";
import { resolveClassSubjectForWrite } from "@/lib/taxonomy-alias";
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
  if (!can(tenant, PERMISSIONS.questionCreate)) {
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
  if (!Array.isArray(output.questions) || output.questions.length === 0) {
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
  const chosen = output.questions.filter(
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
              chapterId: chapterId || null,
              lessonId: lessonId || null,
              type: item.draft.type,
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

  const nextOutput: ExtractionOutput = {
    fileName: output.fileName ?? "Scanned paper",
    questions: output.questions.map((question) => {
      const questionId = created.get(question.id);
      return questionId ? { ...question, questionId } : question;
    }),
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
  if (!Array.isArray(output.questions)) {
    return { error: t("This extraction has no questions.") };
  }

  const target = output.questions.find((question) => question.id === questionId);
  if (!target) return { error: t("That question is no longer in this extraction.") };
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
  });

  const nextOutput: ExtractionOutput = {
    ...output,
    fileName: output.fileName ?? "Scanned paper",
    questions: output.questions.map((question) =>
      question.id === questionId ? updated : question,
    ),
  };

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
  if (!Array.isArray(output.questions)) {
    return { error: t("This extraction has no questions.") };
  }

  const target = output.questions.find((question) => question.id === questionId);
  if (!target) return { error: t("That question is no longer in this extraction.") };
  if (target.questionId) return { error: t("That question has already been added.") };
  if (target.draft.type !== "CQ") {
    return { error: t("Only a CQ question can be edited here.") };
  }

  const normalized = normalizeExtractionEdit(edit);
  if (!normalized.stem) return { error: t("The question text is required.") };

  const updated = toExtractedQuestion({
    id: target.id,
    draft: { ...target.draft, ...normalized },
    questionId: target.questionId,
  });

  const nextOutput: ExtractionOutput = {
    ...output,
    fileName: output.fileName ?? "Scanned paper",
    questions: output.questions.map((question) =>
      question.id === questionId ? updated : question,
    ),
  };

  await db.aiJob.update({
    where: { id: job.id },
    data: { output: nextOutput as unknown as Prisma.InputJsonValue },
  });

  revalidatePath(`/add/extractions/${job.id}`);
  return {};
}
