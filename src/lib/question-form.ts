import { db } from "@/lib/db";
import { SHAPE_STORAGE_TYPE, type SectionShape } from "@/lib/group-kinds";
import {
  defaultQuestionTypeForShape,
  questionTypeForClassSubject,
} from "@/lib/section-types";
import { resolveClassSubjectForWrite } from "@/lib/taxonomy-alias";

export function formText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Validates the cascading class → subject → chapter → lesson selection from a
 * composer form and returns ids that are safe to store together.
 */
export async function resolveQuestionTaxonomy(formData: FormData) {
  const classId = formText(formData, "classId");
  const subjectId = formText(formData, "subjectId");
  const classSubjectId = formText(formData, "classSubjectId");
  const chapterId = formText(formData, "chapterId");
  const lessonId = formText(formData, "lessonId");

  if (!classId || !subjectId || !classSubjectId) {
    return { ok: false as const, error: "Choose a class, subject and lesson bank." };
  }

  const resolved = await resolveClassSubjectForWrite(classId, classSubjectId);
  if (!resolved.ok || resolved.link.subjectId !== subjectId) {
    return {
      ok: false as const,
      error: "That class and subject combination is not available.",
    };
  }

  let chapter: string | null = null;
  if (chapterId) {
    const found = await db.chapter.findUnique({
      where: { id: chapterId },
      select: { classSubjectId: true },
    });
    if (!found || found.classSubjectId !== classSubjectId) {
      return {
        ok: false as const,
        error: "That chapter does not belong to the chosen subject.",
      };
    }
    chapter = chapterId;
  }

  let lesson: string | null = null;
  if (lessonId) {
    const found = await db.lesson.findUnique({
      where: { id: lessonId },
      select: { chapterId: true },
    });
    if (!found || found.chapterId !== chapter) {
      return {
        ok: false as const,
        error: "That lesson does not belong to the chosen chapter.",
      };
    }
    lesson = lessonId;
  }

  return {
    ok: true as const,
    data: {
      classId: resolved.link.classId,
      subjectId,
      classSubjectId,
      chapterId: chapter,
      lessonId: lesson,
    },
  };
}

/**
 * The question type picked in an authoring form decides how the question is
 * stored. Older callers send no key: they keep the posted type and, when the
 * pair offers it, get the default type for that shape.
 */
export async function resolveQuestionType(
  formData: FormData,
  classId: string,
  subjectId: string,
  postedType: "MCQ" | "CQ",
): Promise<
  | { ok: true; questionTypeKey: string | null; type: "MCQ" | "CQ" }
  | { ok: false; error: string }
> {
  const key = formText(formData, "questionTypeKey");
  if (!key) {
    const fallbackShape: SectionShape = postedType === "MCQ" ? "mcq" : "parts";
    const fallback = await defaultQuestionTypeForShape(
      classId,
      subjectId,
      fallbackShape,
    );
    return {
      ok: true,
      questionTypeKey: fallback?.key ?? null,
      type: fallback ? SHAPE_STORAGE_TYPE[fallback.shape] : postedType,
    };
  }

  const chosen = await questionTypeForClassSubject(key, classId, subjectId);
  if (!chosen) {
    return {
      ok: false,
      error: "That question type is not available for this class and subject.",
    };
  }
  return {
    ok: true,
    questionTypeKey: chosen.key,
    type: SHAPE_STORAGE_TYPE[chosen.shape],
  };
}

/**
 * Rebuilds a question's attachments from submitted media ids. Only assets in
 * the same scope (one institution, or the global bank) can be attached.
 */
export async function syncQuestionMedia(
  questionId: string,
  formData: FormData,
  institutionId: string | null,
) {
  const ids = Array.from(
    new Set(
      formData
        .getAll("mediaId")
        .filter((value): value is string => typeof value === "string" && value.length > 0),
    ),
  ).slice(0, 12);

  const assets = ids.length
    ? await db.mediaAsset.findMany({
        where: { id: { in: ids }, institutionId },
        select: { id: true },
      })
    : [];

  await db.questionMedia.deleteMany({ where: { questionId } });
  if (assets.length) {
    await db.questionMedia.createMany({
      data: assets.map((asset, index) => ({
        questionId,
        mediaId: asset.id,
        role: "STEM",
        order: index,
      })),
    });
  }
}
