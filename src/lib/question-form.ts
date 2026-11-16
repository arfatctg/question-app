import { db } from "@/lib/db";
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
