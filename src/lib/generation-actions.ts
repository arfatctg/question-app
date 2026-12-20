"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import {
  generateCurriculumQuestions,
  generateGroupItems,
  generateQuestions,
  type GeneratedDraft,
} from "@/lib/ai/generate";
import type {
  PrimaryScanKind,
  PrimaryScanSectionDraft,
} from "@/lib/ai/primary-scan";
import { generationDenial } from "@/lib/ai/generation-grant";
import { webCapability } from "@/lib/ai/provider";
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
import { getT } from "@/i18n/server";
import type { ActionState } from "@/lib/form-state";
import {
  listSourceChapters,
  listTaxonomyChapters,
  loadChapterText,
  MAX_SOURCE_CHARS,
  type SourceChapter,
} from "@/lib/generation-sources";
import {
  parseCurriculumGenerationRequest,
  parseGenerationRequest,
  totalGenerationAmount,
  type AmountMode,
  type CurriculumQuestionType,
  type DifficultyChoice,
  type GenerationType,
  type LetterMode,
} from "@/lib/generation-request";
import { lessonForChapter } from "@/lib/generation-placement";
import {
  isGroupShape,
  isPrimaryLevel,
  isTableCompletionType,
  SHAPE_STORAGE_TYPE,
  type GroupItem,
  type GroupKindDef,
  type SectionShape,
  type SectionTypeOption,
} from "@/lib/group-kinds";
import { PERMISSIONS } from "@/lib/permissions";
import { getBooksEnabled } from "@/lib/platform-settings";
import { buildFingerprint } from "@/lib/question-fingerprint";
import {
  defaultQuestionTypeForShape,
  sectionTypesForClassSubject,
} from "@/lib/section-types";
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
import { canMaster } from "@/lib/session";
import { requireWriteAccess } from "@/lib/subscription-access";
import { resolveClassSubjectForWrite } from "@/lib/taxonomy-alias";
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
  /** Present only for curriculum runs; book runs leave it out. */
  source?: "curriculum";
  /** Whether `amount` was the whole run or one chapter's share. */
  amountMode?: AmountMode;
  chapterTitles?: string[];
  /** Lessons the run was told to cover; empty means the whole chapter. */
  lessonIds?: string[];
  difficulty?: DifficultyChoice;
  webSearchRequested?: boolean;
  webSearchUsed?: boolean;
  notice?: string;
  /** How many of the committed questions were published rather than drafted. */
  published?: number;
  /** The registry types a curriculum run wrote, in the order they were asked for. */
  types?: {
    key: string;
    label: string;
    labelBn: string;
    shape: SectionShape;
    amount: number;
  }[];
  /** Set on a curriculum run for a primary class: it writes group sections. */
  primary?: boolean;
  sections?: PrimaryScanSectionDraft[];
  allowedKinds?: PrimaryScanKind[];
  /** Section types already appended to the bank by this run. */
  committedSections?: string[];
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
  const t = await getT();
  if (!(await getBooksEnabled())) {
    return {
      error: t("Textbooks are turned off. Generate from the curriculum instead."),
    };
  }

  const classSubjectId = text(formData, "classSubjectId");
  if (!classSubjectId) return { error: t("Choose a class and subject.") };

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
  if (!link) return { error: t("That class and subject pairing is not available.") };

  const sources = await listSourceChapters(classSubjectId);
  const availableChapters = sources.filter((chapter) => chapter.pageCount > 0);
  if (availableChapters.length === 0) {
    return {
      error: t("This subject has no published book chapters with text yet."),
    };
  }

  const parsed = parseGenerationRequest({
    chapterIds: formData.getAll("chapterIds"),
    availableChapterIds: availableChapters.map((chapter) => chapter.id),
    type: formData.get("type"),
    amount: formData.get("amount"),
  });
  if (!parsed.ok) return { error: t.text(parsed.error) };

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
    return { error: t("The chosen chapters have no readable text yet.") };
  }

  const ai = await loadAiConfig();
  if (!ai.ok) return { error: t.text(ai.error) };

  if (context.institutionId) {
    const run = await consumeQuota(context.institutionId, QUOTA.generationRun, 1);
    if (!run.ok) return { error: t.text(run.error) };

    const questions = await consumeQuota(
      context.institutionId,
      QUOTA.generationBooks,
      request.amount,
    );
    if (!questions.ok) {
      await releaseQuota(context.institutionId, QUOTA.generationRun, 1);
      return { error: t.text(questions.error) };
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
      await releaseQuota(
        context.institutionId,
        QUOTA.generationBooks,
        request.amount,
      );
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
    return { error: t.text(result.error) };
  }

  const questions: ExtractedQuestion[] = result.drafts.map((draft, index) =>
    toExtractedQuestion({ id: `q${index + 1}`, draft }),
  );

  if (context.institutionId && questions.length < request.amount) {
    await releaseQuota(
      context.institutionId,
      QUOTA.generationBooks,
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

type GenerationPlan = {
  key: string;
  amount: number;
  label: string;
  labelBn: string;
  shape: SectionShape;
  storage: GenerationType;
  questionType: CurriculumQuestionType | null;
  itemCount: number | null;
  letterMode: LetterMode | null;
  type: SectionTypeOption | null;
};

async function runCurriculumGeneration(
  context: StartContext,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const classSubjectId = text(formData, "classSubjectId");
  if (!classSubjectId) return { error: t("Choose a class and subject.") };

  const link = await db.classSubject.findFirst({
    where: {
      id: classSubjectId,
      isActive: true,
      class: { isActive: true },
      subject: { isActive: true },
    },
    select: {
      classId: true,
      subjectId: true,
      class: { select: { name: true, nameBn: true, level: true } },
      subject: { select: { name: true, nameBn: true } },
    },
  });
  if (!link) return { error: t("That class and subject pairing is not available.") };

  const primaryClass = isPrimaryLevel(link.class.level);
  const [chapters, registeredTypes] = await Promise.all([
    listTaxonomyChapters(classSubjectId),
    sectionTypesForClassSubject(link.classId, link.subjectId),
  ]);
  if (chapters.length === 0) {
    return {
      error: t(
        "This subject has no chapters yet. Add them in Taxonomy → Chapters & lessons.",
      ),
    };
  }

  // A primary class writes GROUP sections, so only group-shaped types apply.
  const allowedTypes = primaryClass
    ? registeredTypes.filter((type) => isGroupShape(type.shape))
    : registeredTypes;
  const typesByKey = new Map(allowedTypes.map((type) => [type.key, type]));

  const selectedKeys = formData
    .getAll("typeKey")
    .filter((value): value is string => typeof value === "string");

  const parsed = parseCurriculumGenerationRequest({
    chapterIds: formData.getAll("chapterIds"),
    availableChapterIds: chapters.map((chapter) => chapter.id),
    lessonIds: formData.getAll("lessonIds"),
    availableLessons: chapters.flatMap((chapter) =>
      chapter.lessons.map((lesson) => ({
        lessonId: lesson.id,
        chapterId: chapter.id,
      })),
    ),
    availableTypes: allowedTypes.map((type) => type.key),
    selections: selectedKeys.map((key) => ({
      key,
      amount: formData.get(`amount.${key}`),
      itemCount: formData.get(`items.${key}`),
      letterMode: formData.get(`letterMode.${key}`),
    })),
    type: formData.get("type"),
    amount: formData.get("amount"),
    amountMode: formData.get("amountMode"),
    language: formData.get("language"),
    webSearch: formData.get("webSearch"),
    difficulty: formData.get("difficulty"),
  });
  if (!parsed.ok) return { error: t.text(parsed.error) };

  const request = parsed.data;
  const plans: GenerationPlan[] = request.types.map((selection) => {
    if (!selection.key) {
      const fallback = request.fallbackType ?? "CQ";
      return {
        key: "",
        amount: selection.amount,
        label: fallback,
        labelBn: fallback,
        shape: fallback === "MCQ" ? "mcq" : "parts",
        storage: fallback,
        questionType: null,
        itemCount: null,
        letterMode: null,
        type: null,
      };
    }
    const type = typesByKey.get(selection.key)!;
    // A registry row still stored as TOPIC keeps generating tables until the
    // TABLE_COMPLETION enum migration reaches that database.
    const shape: SectionShape = isTableCompletionType(type)
      ? "table_completion"
      : type.shape;
    return {
      key: type.key,
      amount: selection.amount,
      label: type.label,
      labelBn: type.labelBn,
      shape,
      storage: SHAPE_STORAGE_TYPE[shape],
      questionType: {
        key: type.key,
        label: type.label,
        labelBn: type.labelBn,
        instruction: type.instruction,
        instructionBn: type.instructionBn,
        shape,
        perItemMarks: type.perItemMarks,
        defaultChoose: type.defaultChoose,
      },
      itemCount: selection.itemCount ?? null,
      letterMode: selection.letterMode ?? null,
      type,
    };
  });
  const primary = primaryClass && allowedTypes.length > 0;
  const effective = totalGenerationAmount(
    request.types,
    request.amountMode,
    request.chapterIds.length,
  );

  const chosenIds = new Set(request.chapterIds);
  const chosen = chapters.filter((chapter) => chosenIds.has(chapter.id));
  const chosenLessonIds = new Set(request.lessonIds);
  const promptChapters = chosen.map((chapter) => {
    const picked = chapter.lessons.filter((lesson) =>
      chosenLessonIds.has(lesson.id),
    );
    return {
      id: chapter.id,
      title: chapter.title,
      titleBn: chapter.titleBn,
      lessons: (picked.length > 0 ? picked : chapter.lessons).map(
        (lesson) => lesson.titleBn?.trim() || lesson.title,
      ),
    };
  });
  const lessonsByChapter = new Map(
    chosen.map((chapter) => [chapter.id, chapter]),
  );

  const ai = await loadAiConfig();
  if (!ai.ok) return { error: t.text(ai.error) };

  const web = webCapability(ai.config);
  const webSearch = request.webSearch && web.supported;

  if (context.institutionId) {
    const run = await consumeQuota(context.institutionId, QUOTA.generationRun, 1);
    if (!run.ok) return { error: t.text(run.error) };

    const questions = await consumeQuota(
      context.institutionId,
      QUOTA.generationCurriculum,
      effective,
    );
    if (!questions.ok) {
      await releaseQuota(context.institutionId, QUOTA.generationRun, 1);
      return { error: t.text(questions.error) };
    }
  }

  const titles = chosen.map((chapter) => chapter.titleBn?.trim() || chapter.title);
  const label = `${link.subject.name}: ${titles.join(", ")}`.slice(0, 200);
  // The browsed class is what the review page shows; questions are still
  // stored against the curriculum owner (link.classId).
  const browsedClassId = text(formData, "classId") || link.classId;
  const allowedKinds: PrimaryScanKind[] = allowedTypes.flatMap((type) =>
    isGroupShape(type.shape)
      ? [
          {
            key: type.key,
            label: type.label,
            labelBn: type.labelBn,
            instruction: type.instruction,
            instructionBn: type.instructionBn,
            shape: type.shape,
            perItemMarks: type.perItemMarks,
            defaultChoose: type.defaultChoose,
          },
        ]
      : [],
  );
  const meta: GenerationMeta = {
    classId: browsedClassId,
    classSubjectId,
    chapterIds: request.chapterIds,
    bookId: null,
    type: plans[0].storage,
    amount: effective,
    language: request.language,
    label,
    source: "curriculum",
    amountMode: request.amountMode,
    chapterTitles: titles,
    lessonIds: request.lessonIds,
    difficulty: request.difficulty,
    webSearchRequested: request.webSearch,
    webSearchUsed: false,
    types: plans.map((plan) => ({
      key: plan.key,
      label: plan.label,
      labelBn: plan.labelBn,
      shape: plan.shape,
      amount: plan.amount,
    })),
    ...(primary
      ? {
          primary: true,
          sections: [],
          allowedKinds,
          committedSections: [],
        }
      : {}),
  };

  const totalSteps = Math.max(
    1,
    plans.reduce(
      (sum, _plan) =>
        sum + (request.amountMode === "perChapter" ? promptChapters.length : 1),
      0,
    ),
  );

  const job = await db.aiJob.create({
    data: {
      institutionId: context.institutionId,
      kind: GENERATION_KIND,
      status: "PROCESSING",
      output: {
        ...meta,
        fileName: label,
        questions: [],
        progress: {
          done: 0,
          total: totalSteps,
          produced: 0,
          target: effective,
        },
      } as unknown as Prisma.InputJsonValue,
      createdById: context.actorId,
    },
    select: { id: true },
  });

  const classNames = {
    className: link.class.name,
    classNameBn: link.class.nameBn,
    subjectName: link.subject.name,
    subjectNameBn: link.subject.nameBn,
  };

  void (async () => {
    let provider: string | null = null;
    let model: string | null = null;
    let tokensUsed: number | null = null;
    let webSearchUsed = false;
    let notice: string | undefined;
    let firstError: string | null = null;
    const drafts: GeneratedDraft[] = [];
    const sections = new Map<string, GroupItem[]>();
    let doneSteps = 0;

    const addTokens = (next: number | null) => {
      if (next !== null) tokensUsed = (tokensUsed ?? 0) + next;
    };
    const addNotice = (next: string | undefined) => {
      if (next) notice = notice ? `${notice} ${next}` : next;
    };
    const reportProgress = async (stepLabel?: string) => {
      const currentProduced = primary
        ? Array.from(sections.values()).reduce((s, arr) => s + arr.length, 0)
        : drafts.length;
      await db.aiJob
        .update({
          where: { id: job.id },
          data: {
            output: {
              ...meta,
              fileName: label,
              questions: [],
              progress: {
                done: doneSteps,
                total: totalSteps,
                produced: currentProduced,
                target: effective,
                ...(stepLabel ? { label: stepLabel } : {}),
              },
            } as unknown as Prisma.InputJsonValue,
          },
        })
        .catch(() => undefined);
    };

    try {
      for (const plan of plans) {
        const planLabel = plan.labelBn || plan.label;
        if (primary) {
          if (!plan.type || !isGroupShape(plan.shape)) continue;
          const def: GroupKindDef = {
            key: plan.type.key,
            label: plan.type.label,
            labelBn: plan.type.labelBn,
            instruction: plan.type.instruction,
            instructionBn: plan.type.instructionBn,
            shape: plan.shape,
            perItemMarks: plan.type.perItemMarks,
            defaultChoose: plan.type.defaultChoose,
          };
          const chapterSets =
            request.amountMode === "perChapter"
              ? promptChapters.map((chapter) => [chapter])
              : [promptChapters];
          for (const chapterSet of chapterSets) {
            const result = await generateGroupItems({
              groupKind: plan.key,
              def,
              ...classNames,
              count: plan.amount,
              language: request.language,
              chapters: chapterSet,
              withAnswers: true,
            });
            doneSteps += 1;
            if (!result.ok) {
              firstError ??= result.error;
              await reportProgress(planLabel);
              continue;
            }
            provider ??= result.provider;
            model ??= result.model;
            addTokens(result.tokensUsed);
            const onlyChapter =
              chapterSet.length === 1 ? chapterSet[0].id : null;
            const target = sections.get(plan.key) ?? [];
            target.push(
              ...result.items.map((item) => ({
                ...item,
                chapterId: item.chapterId ?? onlyChapter ?? undefined,
              })),
            );
            sections.set(plan.key, target);
            const chTitle =
              chapterSet.length === 1
                ? chapterSet[0].titleBn?.trim() || chapterSet[0].title
                : "";
            await reportProgress(chTitle ? `${planLabel} · ${chTitle}` : planLabel);
          }
          continue;
        }

        const baseSteps = doneSteps;
        const result = await generateCurriculumQuestions({
          ...classNames,
          chapters: promptChapters,
          type: plan.storage,
          amount: plan.amount,
          language: request.language,
          webSearch,
          difficulty: request.difficulty,
          perChapter: request.amountMode === "perChapter" ? plan.amount : null,
          questionType: plan.questionType,
          itemCount: plan.itemCount,
          letterMode: plan.letterMode,
          onProgress: async (info) => {
            doneSteps = baseSteps + info.chapterIndex;
            const currentProduced = drafts.length + info.produced;
            await db.aiJob
              .update({
                where: { id: job.id },
                data: {
                  output: {
                    ...meta,
                    fileName: label,
                    questions: [],
                    progress: {
                      done: doneSteps,
                      total: totalSteps,
                      produced: currentProduced,
                      target: effective,
                      label: `${planLabel} · ${info.chapterTitle}`,
                    },
                  } as unknown as Prisma.InputJsonValue,
                },
              })
              .catch(() => undefined);
          },
        });
        doneSteps =
          baseSteps +
          (request.amountMode === "perChapter" ? promptChapters.length : 1);
        if (!result.ok) {
          firstError ??= result.error;
          await reportProgress(planLabel);
          continue;
        }
        provider ??= result.provider;
        model ??= result.model;
        addTokens(result.tokensUsed);
        webSearchUsed = webSearchUsed || result.webSearchUsed === true;
        addNotice(result.notice);
        drafts.push(
          ...result.drafts.map((draft) => ({
            ...draft,
            questionTypeKey: plan.key || null,
          })),
        );
        await reportProgress(planLabel);
      }

      const sectionDrafts: PrimaryScanSectionDraft[] = primary
        ? plans.flatMap((plan) => {
            const items = sections.get(plan.key) ?? [];
            return items.length > 0 ? [{ groupKind: plan.key, items }] : [];
          })
        : [];
      const produced = primary
        ? sectionDrafts.reduce((sum, section) => sum + section.items.length, 0)
        : drafts.length;

      if (produced === 0) {
        if (context.institutionId) {
          await releaseQuota(context.institutionId, QUOTA.generationRun, 1);
          await releaseQuota(
            context.institutionId,
            QUOTA.generationCurriculum,
            effective,
          );
        }
        const error =
          firstError ??
          (primary
            ? t("The AI did not return any primary items. Try again.")
            : t("The AI did not return any questions. Try again."));
        await db.aiJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            provider,
            model,
            error: error.slice(0, 1000),
            output: {
              ...meta,
              fileName: label,
              questions: [],
            } as unknown as Prisma.InputJsonValue,
          },
        });
        revalidatePath(context.listPath);
        revalidatePath(`${context.reviewBase}/${job.id}`);
        return;
      }

      const questions: ExtractedQuestion[] = primary
        ? []
        : drafts.map((draft, index) => {
            const chapterId = draft.chapterId ?? null;
            const chapter = chapterId ? lessonsByChapter.get(chapterId) : undefined;
            return toExtractedQuestion({
              id: `q${index + 1}`,
              draft,
              chapterId,
              lessonId: chapter ? lessonForChapter(chapter, chosenLessonIds) : null,
            });
          });

      if (context.institutionId && produced < effective) {
        await releaseQuota(
          context.institutionId,
          QUOTA.generationCurriculum,
          effective - produced,
        );
      }

      const finalNotice =
        notice ?? (request.webSearch && !web.supported ? web.reason : undefined);
      const succeeded: GenerationMeta = {
        ...meta,
        webSearchUsed,
        ...(finalNotice ? { notice: finalNotice } : {}),
      };

      await db.aiJob.update({
        where: { id: job.id },
        data: {
          status: "SUCCEEDED",
          provider,
          model,
          tokensUsed,
          output: {
            ...succeeded,
            fileName: label,
            questions,
            ...(primary ? { sections: sectionDrafts } : {}),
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
          type: meta.type,
          types: plans.map((plan) => plan.key || plan.label),
          amount: effective,
          amountMode: request.amountMode,
          produced,
          primary,
          chapters: request.chapterIds.length,
          lessons: request.lessonIds.length,
          difficulty: request.difficulty,
          label,
          model,
          source: "curriculum",
          webSearchUsed,
        },
      });
    } catch (err) {
      if (context.institutionId) {
        await releaseQuota(context.institutionId, QUOTA.generationRun, 1);
        await releaseQuota(
          context.institutionId,
          QUOTA.generationCurriculum,
          effective,
        );
      }
      const message =
        err instanceof Error ? err.message : "Generation failed unexpectedly.";
      await db.aiJob
        .update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            error: message.slice(0, 1000),
          },
        })
        .catch(() => undefined);
    } finally {
      revalidatePath(context.listPath);
      revalidatePath(`${context.reviewBase}/${job.id}`);
    }
  })();

  revalidatePath(context.listPath);
  redirect(`${context.reviewBase}/${job.id}`);
}

export async function startCurriculumGeneration(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireMasterGeneration();
  return runCurriculumGeneration(
    {
      actorId: session.user.id,
      institutionId: null,
      reviewBase: "/master/generate",
      listPath: "/master/generate",
    },
    formData,
  );
}

export async function startInstitutionCurriculumGeneration(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const tenant = await requireTenant();

  const denial = await generationDenial(tenant, "curriculum");
  if (denial) return { error: t.text(denial) };

  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { error: t.text(write.error) };

  return runCurriculumGeneration(
    {
      actorId: tenant.user.id,
      institutionId: tenant.institution.id,
      reviewBase: "/add/generate",
      listPath: "/add",
    },
    formData,
  );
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
  const t = await getT();
  const tenant = await requireTenant();

  const denial = await generationDenial(tenant, "books");
  if (denial) return { error: t.text(denial) };

  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { error: t.text(write.error) };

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
  /** Only master commits may publish straight away; institution rows always do. */
  canPublish: boolean;
};

async function commitGeneratedQuestions(
  context: CommitContext,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const inLibrary = context.institutionId
    ? t("These questions have already been added to your library.")
    : t("These questions have already been added to the bank.");

  const jobId = text(formData, "jobId");
  if (!jobId) return { error: t("Generation is missing.") };

  const job = await db.aiJob.findFirst({
    where: {
      id: jobId,
      institutionId: context.institutionId,
      kind: GENERATION_KIND,
    },
    select: { id: true, output: true },
  });
  if (!job) return { error: t("That generation could not be found.") };

  const output = (job.output ?? {}) as Partial<GenerationOutput>;
  if (!Array.isArray(output.questions) || output.questions.length === 0) {
    return { error: t("This generation has no questions to add.") };
  }
  if (output.committedAt) {
    return { error: inLibrary };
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

  const publish = formData.get("publish") === "on";
  if (publish && !context.canPublish) {
    return { error: t("You do not have permission to publish questions.") };
  }

  const classId = text(formData, "classId");
  const classSubjectId = text(formData, "classSubjectId");
  const flatChapterId = text(formData, "chapterId");
  const flatLessonId = text(formData, "lessonId");

  if (!classId || !classSubjectId) {
    return { error: t("Choose the class and subject for these questions.") };
  }

  const resolved = await resolveClassSubjectForWrite(classId, classSubjectId);
  if (!resolved.ok) return { error: t.text(resolved.error) };
  const link = resolved.link;

  /**
   * Each question carries its own chapter and lesson; the flat pair is the
   * fallback for review pages without per-question placement and extractions.
   */
  const placements = chosen.map((item) => {
    const ownChapterId = text(formData, `placement.${item.id}.chapterId`);
    const ownLessonId = text(formData, `placement.${item.id}.lessonId`);

    if (ownChapterId) {
      return { item, chapterId: ownChapterId, lessonId: ownLessonId || null };
    }
    if (item.chapterId) {
      return {
        item,
        chapterId: item.chapterId,
        lessonId: item.lessonId || ownLessonId || null,
      };
    }
    return {
      item,
      chapterId: flatChapterId || null,
      lessonId: flatLessonId || ownLessonId || null,
    };
  });
  const placementByQuestion = new Map(
    placements.map((placement) => [placement.item.id, placement]),
  );

  const wantedChapters = Array.from(
    new Set(
      placements
        .map((placement) => placement.chapterId)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  if (wantedChapters.length > 0) {
    const found = await db.chapter.findMany({
      where: { id: { in: wantedChapters }, classSubjectId },
      select: { id: true },
    });
    if (found.length !== wantedChapters.length) {
      return {
        error: t("One of the chosen chapters does not belong to the chosen subject."),
      };
    }
  }

  const withLesson = placements.filter((placement) => placement.lessonId);
  if (withLesson.some((placement) => !placement.chapterId)) {
    return { error: t("Choose a chapter before the lesson.") };
  }
  if (withLesson.length > 0) {
    const lessons = await db.lesson.findMany({
      where: {
        id: { in: Array.from(new Set(withLesson.map((placement) => placement.lessonId as string))) },
      },
      select: { id: true, chapterId: true },
    });
    const chapterByLesson = new Map(
      lessons.map((lesson) => [lesson.id, lesson.chapterId]),
    );
    if (
      withLesson.some(
        (placement) =>
          chapterByLesson.get(placement.lessonId as string) !== placement.chapterId,
      )
    ) {
      return {
        error: t("One of the chosen lessons does not belong to its question's chapter."),
      };
    }
  }

  if (context.institutionId) {
    const capacity = await questionCapacity(context.institutionId, chosen.length);
    if (!capacity.ok) return { error: t.text(capacity.error) };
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

  const [mcqType, cqType, registeredTypes] = await Promise.all([
    defaultQuestionTypeForShape(link.classId, link.subjectId, "mcq"),
    defaultQuestionTypeForShape(link.classId, link.subjectId, "parts"),
    sectionTypesForClassSubject(link.classId, link.subjectId),
  ]);
  const typeByKey = new Map(registeredTypes.map((type) => [type.key, type]));
  // A curriculum draft names the type it was written as; anything else (an
  // import, an older job) gets the registry's default for its storage shape.
  const questionTypeKeyFor = (draft: QuestionDraft) => {
    const typed = draft.questionTypeKey
      ? typeByKey.get(draft.questionTypeKey)
      : undefined;
    if (typed && SHAPE_STORAGE_TYPE[typed.shape] === draft.type) {
      return typed.key;
    }
    return (draft.type === "MCQ" ? mcqType : cqType)?.key ?? null;
  };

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

          const placement = placementByQuestion.get(item.id);
          const question = await tx.question.create({
            data: {
              institutionId: context.institutionId,
              classId: link.classId,
              classSubjectId,
              subjectId: link.subjectId,
              chapterId: placement?.chapterId ?? null,
              lessonId: placement?.lessonId ?? null,
              type: item.draft.type,
              questionTypeKey: questionTypeKeyFor(item.draft),
              language: item.draft.language,
              difficulty: item.draft.difficulty ?? null,
              status:
                context.institutionId || publish ? "PUBLISHED" : "DRAFT",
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
          ? context.institutionId
            ? t("Every selected question is already in your library.")
            : t("Every selected question is already in the bank.")
          : t("Nothing could be added."),
    };
  }

  const nextOutput: GenerationOutput = {
    ...(output as GenerationOutput),
    fileName: output.fileName ?? output.label ?? "Questions",
    questions: output.questions.map((question) => {
      const questionId = created.get(question.id);
      return questionId ? { ...question, questionId } : question;
    }),
    committedAt: new Date().toISOString(),
    imported: created.size,
    skipped,
    published:
      context.institutionId || publish ? created.size : 0,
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
      chapterIds: wantedChapters,
      published: context.institutionId || publish ? created.size : 0,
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
      canPublish: canMaster(session, PERMISSIONS.questionPublish),
    },
    formData,
  );
}

export async function commitInstitutionGeneration(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const tenant = await requireTenant();

  const denial = await generationDenial(tenant);
  if (denial) return { error: t.text(denial) };

  return commitGeneratedQuestions(
    {
      actorId: tenant.user.id,
      institutionId: tenant.institution.id,
      reviewBase: "/add/generate",
      canPublish: false,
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
  const t = await getT();
  const job = await db.aiJob.findFirst({
    where: { id: jobId, institutionId, kind: GENERATION_KIND },
    select: { id: true, output: true },
  });
  if (!job) return { error: t("That generation could not be found.") };

  const output = (job.output ?? {}) as Partial<GenerationOutput>;
  if (output.committedAt) {
    return {
      error: institutionId
        ? t("These questions have already been added to your library.")
        : t("These questions have already been added to the bank."),
    };
  }
  if (!Array.isArray(output.questions)) {
    return { error: t("This generation has no questions.") };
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
    fileName: output.fileName ?? output.label ?? "Questions",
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
  const t = await getT();
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
    return { error: t("Choose one of the answer options.") };
  }

  const stored = await loadStoredGeneration(context.institutionId, jobId);
  if ("error" in stored) return { error: stored.error };

  const { output } = stored;
  const questions = output.questions ?? [];
  const target = questions.find((question) => question.id === questionId);
  if (!target) return { error: t("That question is no longer in this generation.") };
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
    chapterId: target.chapterId ?? null,
    lessonId: target.lessonId ?? null,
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
  const t = await getT();
  const stored = await loadStoredGeneration(context.institutionId, jobId);
  if ("error" in stored) return { error: stored.error };

  const { output } = stored;
  const questions = output.questions ?? [];
  const target = questions.find((question) => question.id === questionId);
  if (!target) return { error: t("That question is no longer in this generation.") };
  if (target.questionId) return { error: t("That question has already been added.") };

  const normalized = normalizeExtractionEdit(edit);
  // A registry written type keeps its prompt in part "a" and leaves the stem blank;
  // a grid or story draft keeps everything in its own object.
  const keepsParts = target.draft.type === "CQ" && normalized.parts.length > 0;
  const keepsTable =
    target.draft.type === "CQ" &&
    Boolean(
      target.draft.tableCompletion ||
        target.draft.matchingColumns ||
        target.draft.sentenceOrder,
    );
  if (!normalized.stem && !keepsParts && !keepsTable) {
    return { error: t("The question text is required.") };
  }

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
    chapterId: target.chapterId ?? null,
    lessonId: target.lessonId ?? null,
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
  const t = await getT();
  const tenant = await requireTenant();
  const denial = await generationDenial(tenant);
  if (denial) return { error: t.text(denial) };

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
  const t = await getT();
  const tenant = await requireTenant();
  const denial = await generationDenial(tenant);
  if (denial) return { error: t.text(denial) };

  return saveGeneratedEdit(
    { institutionId: tenant.institution.id, reviewBase: "/add/generate" },
    jobId,
    questionId,
    edit,
  );
}
