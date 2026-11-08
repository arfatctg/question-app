"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { generateQuestions } from "@/lib/ai/generate";
import { generationDenial } from "@/lib/ai/generation-grant";
import {
  loadAiConfig,
  normalizeExtractionEdit,
  toExtractedQuestion,
  type ExtractedQuestion,
  type ExtractionOutput,
  type ExtractionQuestionEdit,
} from "@/lib/ai/extract";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/form-state";
import {
  listSourceChapters,
  loadChapterText,
  MAX_SOURCE_CHARS,
  type SourceChapter,
} from "@/lib/generation-sources";
import {
  parseGenerationRequest,
  type GenerationType,
} from "@/lib/generation-request";
import { PERMISSIONS } from "@/lib/permissions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import {
  validateQuestionDraft,
  type QuestionDraft,
  type QuestionLanguageValue,
} from "@/lib/questions";
import {
  consumeQuota,
  questionCapacity,
  QUOTA,
  releaseQuota,
} from "@/lib/quota";
import {
  checkRateLimit,
  RATE_LIMITS,
  retryAfterSeconds,
} from "@/lib/rate-limit";
import { canMaster } from "@/lib/session";
import { requireWriteAccess } from "@/lib/subscription-access";
import { requireTenant } from "@/lib/tenant";

const GENERATION_KIND = "GENERATE_QUESTIONS" as const;

type GenerationMeta = {
  classId: string;
  classSubjectId: string;
  chapterIds: string[];
  bookId: string | null;
  type: GenerationType;
  amount: number;
  language: QuestionLanguageValue;
  label: string;
};

type GenerationOutput = ExtractionOutput & GenerationMeta;

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function chapterLabel(chapters: SourceChapter[]) {
  const books = Array.from(new Set(chapters.map((chapter) => chapter.bookTitle)));
  const titles = chapters
    .map((chapter) => chapter.titleBn?.trim() || chapter.title)
    .join(", ");
  return `${books.join(" · ")}: ${titles}`.slice(0, 200);
}

async function requireMasterGeneration() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/master/generate");
  if (!canMaster(session, PERMISSIONS.questionGenerate)) {
    redirect("/master?denied=1");
  }
  return session;
}

type StartContext = {
  actorId: string;
  institutionId: string | null;
  reviewBase: string;
  listPath: string;
};

async function runGeneration(
  context: StartContext,
  formData: FormData,
): Promise<ActionState> {
  const classSubjectId = text(formData, "classSubjectId");
  if (!classSubjectId) return { error: "Choose a class and subject." };

  const link = await db.classSubject.findFirst({
    where: {
      id: classSubjectId,
      isActive: true,
      class: { isActive: true },
      subject: { isActive: true },
    },
    select: {
      classId: true,
      class: { select: { name: true } },
      subject: { select: { name: true } },
    },
  });
  if (!link) return { error: "That class and subject pairing is not available." };

  const sources = await listSourceChapters(classSubjectId);
  const availableChapters = sources.filter((chapter) => chapter.pageCount > 0);
  if (availableChapters.length === 0) {
    return { error: "This subject has no published book chapters with text yet." };
  }

  const parsed = parseGenerationRequest({
    chapterIds: formData.getAll("chapterIds"),
    availableChapterIds: availableChapters.map((chapter) => chapter.id),
    type: formData.get("type"),
    amount: formData.get("amount"),
  });
  if (!parsed.ok) return { error: parsed.error };

  const request = parsed.data;
  const chosenIds = new Set(request.chapterIds);
  const chosen = availableChapters.filter((chapter) => chosenIds.has(chapter.id));
  const languages = Array.from(new Set(chosen.map((chapter) => chapter.language)));
  const language: QuestionLanguageValue =
    languages.length === 1 ? languages[0] : "MIXED";
  const bookIds = Array.from(new Set(chosen.map((chapter) => chapter.bookId)));

  const source = await loadChapterText(
    chosen.map((chapter) => chapter.id),
    MAX_SOURCE_CHARS,
  );
  if (source.characters === 0) {
    return { error: "The chosen chapters have no readable text yet." };
  }

  const ai = await loadAiConfig();
  if (!ai.ok) return { error: ai.error };

  const limit = checkRateLimit(
    `generation:${context.institutionId ?? "master"}`,
    RATE_LIMITS.generation,
  );
  if (!limit.ok) {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds(limit) / 60));
    return {
      error: `Too many generations started. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
    };
  }

  if (context.institutionId) {
    const run = await consumeQuota(context.institutionId, QUOTA.generationRun, 1);
    if (!run.ok) return { error: run.error };

    const questions = await consumeQuota(
      context.institutionId,
      QUOTA.generation,
      request.amount,
    );
    if (!questions.ok) {
      await releaseQuota(context.institutionId, QUOTA.generationRun, 1);
      return { error: questions.error };
    }
  }

  const label = chapterLabel(chosen);
  const meta: GenerationMeta = {
    classId: link.classId,
    classSubjectId,
    chapterIds: request.chapterIds,
    bookId: bookIds.length === 1 ? bookIds[0] : null,
    type: request.type,
    amount: request.amount,
    language,
    label,
  };

  const job = await db.aiJob.create({
    data: {
      institutionId: context.institutionId,
      kind: GENERATION_KIND,
      status: "PROCESSING",
      output: {
        ...meta,
        fileName: label,
        questions: [],
      } as unknown as Prisma.InputJsonValue,
      createdById: context.actorId,
    },
    select: { id: true },
  });

  const result = await generateQuestions({
    className: link.class.name,
    subjectName: link.subject.name,
    type: request.type,
    amount: request.amount,
    language,
    chapters: source.chapters,
    truncated: source.truncated,
  });

  if (!result.ok) {
    if (context.institutionId) {
      await releaseQuota(context.institutionId, QUOTA.generationRun, 1);
      await releaseQuota(context.institutionId, QUOTA.generation, request.amount);
    }
    await db.aiJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        provider: result.provider ?? null,
        model: result.model ?? null,
        error: result.error.slice(0, 1000),
        output: {
          ...meta,
          fileName: label,
          questions: [],
        } as unknown as Prisma.InputJsonValue,
      },
    });
    revalidatePath(context.listPath);
    return { error: result.error };
  }

  const questions: ExtractedQuestion[] = result.drafts.map((draft, index) =>
    toExtractedQuestion({ id: `q${index + 1}`, draft }),
  );

  if (context.institutionId && questions.length < request.amount) {
    await releaseQuota(
      context.institutionId,
      QUOTA.generation,
      request.amount - questions.length,
    );
  }

  await db.aiJob.update({
    where: { id: job.id },
    data: {
      status: "SUCCEEDED",
      provider: result.provider,
      model: result.model,
      tokensUsed: result.tokensUsed,
      output: {
        ...meta,
        fileName: label,
        questions,
      } as unknown as Prisma.InputJsonValue,
    },
  });

  await recordAudit({
    action: "question.generated",
    entityType: "AiJob",
    entityId: job.id,
    institutionId: context.institutionId,
    actorId: context.actorId,
    metadata: {
      type: request.type,
      amount: request.amount,
      produced: questions.length,
      chapters: request.chapterIds.length,
      label,
      model: result.model,
    },
  });

  revalidatePath(context.listPath);
  redirect(`${context.reviewBase}/${job.id}`);
}

export async function startGeneration(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireMasterGeneration();
  return runGeneration(
    {
      actorId: session.user.id,
      institutionId: null,
      reviewBase: "/master/generate",
      listPath: "/master/generate",
    },
    formData,
  );
}

export async function startInstitutionGeneration(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();

  const denial = await generationDenial(tenant);
  if (denial) return { error: denial };

  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { error: write.error };

  return runGeneration(
    {
      actorId: tenant.user.id,
      institutionId: tenant.institution.id,
      reviewBase: "/add/generate",
      listPath: "/add",
    },
    formData,
  );
}

type CommitContext = {
  actorId: string;
  institutionId: string | null;
  reviewBase: string;
};

async function commitGeneratedQuestions(
  context: CommitContext,
  formData: FormData,
): Promise<ActionState> {
  const library = context.institutionId ? "your library" : "the bank";

  const jobId = text(formData, "jobId");
  if (!jobId) return { error: "Generation is missing." };

  const job = await db.aiJob.findFirst({
    where: {
      id: jobId,
      institutionId: context.institutionId,
      kind: GENERATION_KIND,
    },
    select: { id: true, output: true },
  });
  if (!job) return { error: "That generation could not be found." };

  const output = (job.output ?? {}) as Partial<GenerationOutput>;
  if (!Array.isArray(output.questions) || output.questions.length === 0) {
    return { error: "This generation has no questions to add." };
  }
  if (output.committedAt) {
    return { error: `These questions have already been added to ${library}.` };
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
    return { error: "Select at least one ready question to add." };
  }

  const classId = text(formData, "classId");
  const classSubjectId = text(formData, "classSubjectId");
  const chapterId = text(formData, "chapterId");
  const lessonId = text(formData, "lessonId");

  if (!classId || !classSubjectId) {
    return { error: "Choose the class and subject for these questions." };
  }

  const link = await db.classSubject.findFirst({
    where: {
      id: classSubjectId,
      classId,
      isActive: true,
      class: { isActive: true },
      subject: { isActive: true },
    },
    select: { subjectId: true },
  });
  if (!link) return { error: "That class and subject pairing is not available." };

  if (chapterId) {
    const chapter = await db.chapter.findFirst({
      where: { id: chapterId, classSubjectId },
      select: { id: true },
    });
    if (!chapter) return { error: "That chapter does not belong to the chosen subject." };
  }

  if (lessonId) {
    if (!chapterId) return { error: "Choose a chapter before the lesson." };
    const lesson = await db.lesson.findFirst({
      where: { id: lessonId, chapterId },
      select: { id: true },
    });
    if (!lesson) return { error: "That lesson does not belong to the chosen chapter." };
  }

  if (context.institutionId) {
    const capacity = await questionCapacity(context.institutionId, chosen.length);
    if (!capacity.ok) return { error: capacity.error };
  }

  const existing = await db.question.findMany({
    where: {
      institutionId: context.institutionId,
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
              institutionId: context.institutionId,
              classId,
              classSubjectId,
              subjectId: link.subjectId,
              chapterId: chapterId || null,
              lessonId: lessonId || null,
              type: item.draft.type,
              language: item.draft.language,
              status: context.institutionId ? "PUBLISHED" : "DRAFT",
              marks: validation.marks,
              payload: validation.payload,
              searchText: validation.searchText,
              fingerprint,
              source: (
                item.draft.source ||
                `AI generated · ${output.label ?? "a textbook chapter"}`
              ).slice(0, 200),
              createdById: context.actorId,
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
          ? `Every selected question is already in ${library}.`
          : "Nothing could be added.",
    };
  }

  const nextOutput: GenerationOutput = {
    ...(output as GenerationOutput),
    fileName: output.fileName ?? output.label ?? "Textbook chapters",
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
    action: "question.generation_committed",
    entityType: "AiJob",
    entityId: job.id,
    institutionId: context.institutionId,
    actorId: context.actorId,
    metadata: {
      imported: created.size,
      skipped,
      classSubjectId,
      chapterId: chapterId || null,
    },
  });

  if (context.institutionId) {
    revalidatePath("/add");
    revalidatePath("/library");
    revalidatePath("/papers");
  } else {
    revalidatePath("/master", "layout");
  }
  redirect(`${context.reviewBase}/${job.id}?committed=${created.size}`);
}

export async function commitGeneration(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireMasterGeneration();
  return commitGeneratedQuestions(
    {
      actorId: session.user.id,
      institutionId: null,
      reviewBase: "/master/generate",
    },
    formData,
  );
}

export async function commitInstitutionGeneration(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();

  const denial = await generationDenial(tenant);
  if (denial) return { error: denial };

  return commitGeneratedQuestions(
    {
      actorId: tenant.user.id,
      institutionId: tenant.institution.id,
      reviewBase: "/add/generate",
    },
    formData,
  );
}

type EditContext = {
  institutionId: string | null;
  reviewBase: string;
};

type StoredGeneration = {
  jobId: string;
  output: Partial<GenerationOutput>;
};

async function loadStoredGeneration(
  institutionId: string | null,
  jobId: string,
): Promise<StoredGeneration | { error: string }> {
  const job = await db.aiJob.findFirst({
    where: { id: jobId, institutionId, kind: GENERATION_KIND },
    select: { id: true, output: true },
  });
  if (!job) return { error: "That generation could not be found." };

  const output = (job.output ?? {}) as Partial<GenerationOutput>;
  if (output.committedAt) {
    return {
      error: `These questions have already been added to ${institutionId ? "your library" : "the bank"}.`,
    };
  }
  if (!Array.isArray(output.questions)) {
    return { error: "This generation has no questions." };
  }

  return { jobId: job.id, output };
}

async function saveGenerationOutput(
  jobId: string,
  output: Partial<GenerationOutput>,
  questions: ExtractedQuestion[],
  reviewBase: string,
) {
  const nextOutput: Partial<GenerationOutput> = {
    ...output,
    fileName: output.fileName ?? output.label ?? "Textbook chapters",
    questions,
  };

  await db.aiJob.update({
    where: { id: jobId },
    data: { output: nextOutput as unknown as Prisma.InputJsonValue },
  });

  revalidatePath(`${reviewBase}/${jobId}`);
}

async function saveGeneratedAnswer(
  context: EditContext,
  jobId: string,
  questionId: string,
  correctIndex: number,
): Promise<ActionState> {
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
    return { error: "Choose one of the answer options." };
  }

  const stored = await loadStoredGeneration(context.institutionId, jobId);
  if ("error" in stored) return { error: stored.error };

  const { output } = stored;
  const questions = output.questions ?? [];
  const target = questions.find((question) => question.id === questionId);
  if (!target) return { error: "That question is no longer in this generation." };
  if (target.questionId) return { error: "That question has already been added." };
  if (target.draft.type !== "MCQ") {
    return { error: "Only multiple-choice questions need a marked answer." };
  }
  if (!target.draft.options[correctIndex]?.trim()) {
    return { error: `Option ${"ABCD"[correctIndex]} is empty, so it cannot be the answer.` };
  }

  const updated = toExtractedQuestion({
    id: target.id,
    draft: { ...target.draft, correctIndex },
    questionId: target.questionId,
  });

  await saveGenerationOutput(
    stored.jobId,
    output,
    questions.map((question) => (question.id === questionId ? updated : question)),
    context.reviewBase,
  );
  return {};
}

async function saveGeneratedEdit(
  context: EditContext,
  jobId: string,
  questionId: string,
  edit: ExtractionQuestionEdit,
): Promise<ActionState> {
  const stored = await loadStoredGeneration(context.institutionId, jobId);
  if ("error" in stored) return { error: stored.error };

  const { output } = stored;
  const questions = output.questions ?? [];
  const target = questions.find((question) => question.id === questionId);
  if (!target) return { error: "That question is no longer in this generation." };
  if (target.questionId) return { error: "That question has already been added." };

  const normalized = normalizeExtractionEdit(edit);
  if (!normalized.stem) return { error: "The question text is required." };

  const draft: QuestionDraft = {
    ...target.draft,
    stem: normalized.stem,
    marks: normalized.marks ?? target.draft.marks,
    parts: target.draft.type === "CQ" ? normalized.parts : [],
  };

  if (target.draft.type === "MCQ" && normalized.options) {
    draft.options = normalized.options;
    draft.correctIndex = normalized.correctIndex ?? -1;
  }

  const updated = toExtractedQuestion({
    id: target.id,
    draft,
    questionId: target.questionId,
  });

  await saveGenerationOutput(
    stored.jobId,
    output,
    questions.map((question) => (question.id === questionId ? updated : question)),
    context.reviewBase,
  );
  return {};
}

/** Records the answer the reviewer marked on an MCQ the model left incomplete. */
export async function setGenerationAnswer(
  jobId: string,
  questionId: string,
  correctIndex: number,
): Promise<ActionState> {
  await requireMasterGeneration();
  return saveGeneratedAnswer(
    { institutionId: null, reviewBase: "/master/generate" },
    jobId,
    questionId,
    correctIndex,
  );
}

/** Saves a reviewer's repair of a generated question, CQ or MCQ. */
export async function updateGenerationQuestion(
  jobId: string,
  questionId: string,
  edit: ExtractionQuestionEdit,
): Promise<ActionState> {
  await requireMasterGeneration();
  return saveGeneratedEdit(
    { institutionId: null, reviewBase: "/master/generate" },
    jobId,
    questionId,
    edit,
  );
}

export async function setInstitutionGenerationAnswer(
  jobId: string,
  questionId: string,
  correctIndex: number,
): Promise<ActionState> {
  const tenant = await requireTenant();
  const denial = await generationDenial(tenant);
  if (denial) return { error: denial };

  return saveGeneratedAnswer(
    { institutionId: tenant.institution.id, reviewBase: "/add/generate" },
    jobId,
    questionId,
    correctIndex,
  );
}

export async function setInstitutionGenerationQuestion(
  jobId: string,
  questionId: string,
  edit: ExtractionQuestionEdit,
): Promise<ActionState> {
  const tenant = await requireTenant();
  const denial = await generationDenial(tenant);
  if (denial) return { error: denial };

  return saveGeneratedEdit(
    { institutionId: tenant.institution.id, reviewBase: "/add/generate" },
    jobId,
    questionId,
    edit,
  );
}
