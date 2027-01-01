"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { AiJobKind, Prisma } from "@prisma/client";
import { auth } from "@/auth";
import {
  extractQuestions,
  loadAiConfig,
  normalizeExtractionEdit,
  toExtractedQuestion,
  type ExtractedQuestion,
  type ExtractionOutput,
  type ExtractionQuestionEdit,
} from "@/lib/ai/extract";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { applyExtractedImages } from "@/lib/extraction-images";
import { getT } from "@/i18n/server";
import type { ActionState } from "@/lib/form-state";
import { PERMISSIONS } from "@/lib/permissions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import { hasVisibleHtml, stripHtml, validateQuestionDraft } from "@/lib/questions";
import {
  defaultQuestionTypeForShape,
  resolveDraftQuestionTypeKey,
  sectionTypesForClassSubject,
} from "@/lib/section-types";
import { canMaster } from "@/lib/session";
import { storeUpload } from "@/lib/storage";
import { resolveClassSubjectForWrite } from "@/lib/taxonomy-alias";

/** AI extraction writes to the global bank only; institutionId stays null. */
const EXTRACTION_SCOPE = { institutionId: null } as const;

async function requireExtractionAccess() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/master/imports");
  if (!canMaster(session, PERMISSIONS.questionImport)) redirect("/master?denied=1");
  return session;
}

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function startQuestionExtraction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireExtractionAccess();

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { error: t("Choose an image or PDF of the question paper.") };
  }
  const captureImages = text(formData, "captureImages") === "on";
  if (captureImages && file.type === "application/pdf") {
    return {
      error: t(
        "Have image needs a photo of the page, not a PDF. Choose an image or turn off Have image.",
      ),
    };
  }

  const ai = await loadAiConfig();
  if (!ai.ok) return { error: t.text(ai.error) };

  const stored = await storeUpload(file, "extractions", { allowPdf: true });
  if (!stored.ok) return { error: t.text(stored.error) };

  const kind: AiJobKind =
    stored.file.mimeType === "application/pdf" ? "EXTRACT_PDF" : "EXTRACT_IMAGE";
  const fallbackName = kind === "EXTRACT_PDF" ? "Scanned paper.pdf" : "Scanned paper";
  const fileName = (file.name.trim() || fallbackName).slice(0, 200);

  const job = await db.aiJob.create({
    data: {
      ...EXTRACTION_SCOPE,
      kind,
      status: "PROCESSING",
      inputKey: stored.file.key,
      inputUrl: stored.file.url,
      createdById: session.user.id,
    },
    select: { id: true },
  });

  const bytes = Buffer.from(await file.arrayBuffer());
  const captureFlag = captureImages ? { imageCapture: true } : {};
  const result = await extractQuestions(
    {
      bytes,
      mimeType: stored.file.mimeType,
      fileName,
    },
    { captureImages },
  );

  if (!result.ok) {
    await db.aiJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        provider: result.provider ?? null,
        model: result.model ?? null,
        error: result.error.slice(0, 1000),
        output: { fileName, ...captureFlag } satisfies Partial<ExtractionOutput>,
      },
    });
    revalidatePath("/master/imports");
    return { error: t.text(result.error) };
  }

  const drafts = captureImages
    ? (
        await applyExtractedImages(
          result.drafts,
          { bytes, mimeType: stored.file.mimeType },
          { institutionId: null, uploadedById: session.user.id },
        )
      ).drafts
    : result.drafts;

  const questions: ExtractedQuestion[] = drafts.map((draft, index) =>
    toExtractedQuestion({ id: `q${index + 1}`, draft }),
  );

  if (questions.length === 0) {
    const error = "No questions were found in that file.";
    await db.aiJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        provider: result.provider,
        model: result.model,
        tokensUsed: result.tokensUsed,
        error,
        output: {
          fileName,
          questions: [],
          ...captureFlag,
        } satisfies ExtractionOutput,
      },
    });
    revalidatePath("/master/imports");
    return { error: t.text(error) };
  }

  await db.aiJob.update({
    where: { id: job.id },
    data: {
      status: "SUCCEEDED",
      provider: result.provider,
      model: result.model,
      tokensUsed: result.tokensUsed,
      output: {
        fileName,
        questions,
        ...captureFlag,
      } satisfies ExtractionOutput,
    },
  });

  const valid = questions.filter((question) => question.valid).length;

  await recordAudit({
    action: "question.extracted",
    entityType: "AiJob",
    entityId: job.id,
    actorId: session.user.id,
    metadata: { fileName, questions: questions.length, valid, model: result.model },
  });

  revalidatePath("/master/imports");
  redirect(`/master/imports/extractions/${job.id}`);
}

export async function commitExtraction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireExtractionAccess();

  const jobId = text(formData, "jobId");
  if (!jobId) return { error: t("Extraction is missing.") };

  const job = await db.aiJob.findFirst({
    where: {
      id: jobId,
      ...EXTRACTION_SCOPE,
      kind: { in: ["EXTRACT_IMAGE", "EXTRACT_PDF"] },
    },
    select: { id: true, status: true, output: true },
  });
  if (!job) return { error: t("That extraction could not be found.") };

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  if (!Array.isArray(output.questions) || output.questions.length === 0) {
    return { error: t("This extraction has no questions to add.") };
  }
  if (output.committedAt) {
    return { error: t("These questions have already been added to the bank.") };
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

  const classId = text(formData, "classId");
  const classSubjectId = text(formData, "classSubjectId");
  const chapterId = text(formData, "chapterId");
  const lessonId = text(formData, "lessonId");

  if (!classId || !classSubjectId) {
    return { error: t("Choose the class and subject for these questions.") };
  }

  const resolved = await resolveClassSubjectForWrite(classId, classSubjectId);
  if (!resolved.ok) return { error: t.text(resolved.error) };
  const link = resolved.link;

  if (chapterId) {
    const chapter = await db.chapter.findFirst({
      where: { id: chapterId, classSubjectId: link.id },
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

  const existing = await db.question.findMany({
    where: { institutionId: null, classSubjectId: link.id, deletedAt: null },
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
              institutionId: null,
              classId: link.classId,
              classSubjectId: link.id,
              subjectId: link.subjectId,
              chapterId: chapterId || null,
              lessonId: lessonId || null,
              type: item.draft.type,
              questionTypeKey: resolveDraftQuestionTypeKey(
                item.draft,
                registeredTypes,
                item.draft.type === "MCQ" ? mcqType : cqType,
              ),
              language: item.draft.language,
              status: "DRAFT",
              marks: validation.marks,
              payload: validation.payload,
              searchText: validation.searchText,
              fingerprint,
              source: (item.draft.source || `Extracted from ${output.fileName ?? "a scan"}`).slice(0, 200),
              createdById: session.user.id,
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
          ? t("Every selected question is already in the bank.")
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
    actorId: session.user.id,
    metadata: { imported: created.size, skipped, classSubjectId, chapterId: chapterId || null },
  });

  revalidatePath("/master", "layout");
  redirect(`/master/imports/extractions/${job.id}?committed=${created.size}`);
}

/** Records the answer the reviewer marked on a card the AI could not complete. */
export async function setExtractionAnswer(
  jobId: string,
  questionId: string,
  correctIndex: number,
): Promise<ActionState> {
  const t = await getT();
  await requireExtractionAccess();

  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
    return { error: t("Choose one of the answer options.") };
  }

  const job = await db.aiJob.findFirst({
    where: {
      id: jobId,
      ...EXTRACTION_SCOPE,
      kind: { in: ["EXTRACT_IMAGE", "EXTRACT_PDF"] },
    },
    select: { id: true, output: true },
  });
  if (!job) return { error: t("That extraction could not be found.") };

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  if (output.committedAt) {
    return { error: t("These questions have already been added to the bank.") };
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
      error: t("Option {option} is empty, so it cannot be the answer.", {
        option: "ABCD"[correctIndex],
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

  revalidatePath(`/master/imports/extractions/${job.id}`);
  return {};
}

/** Saves a reviewer's repair of an extracted CQ's stem, parts and marks. */
export async function updateExtractionQuestion(
  jobId: string,
  questionId: string,
  edit: ExtractionQuestionEdit,
): Promise<ActionState> {
  const t = await getT();
  await requireExtractionAccess();

  const job = await db.aiJob.findFirst({
    where: {
      id: jobId,
      ...EXTRACTION_SCOPE,
      kind: { in: ["EXTRACT_IMAGE", "EXTRACT_PDF"] },
    },
    select: { id: true, output: true },
  });
  if (!job) return { error: t("That extraction could not be found.") };

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  if (output.committedAt) {
    return { error: t("These questions have already been added to the bank.") };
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

  revalidatePath(`/master/imports/extractions/${job.id}`);
  return {};
}
