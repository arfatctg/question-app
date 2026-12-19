import { db } from "@/lib/db";

/**
 * The class whose curriculum a class actually uses. Aliases resolve in one hop:
 * if the target is itself an alias the chain is ignored and the class keeps
 * its own curriculum, so no cycle can hide in the data.
 */
export async function curriculumOwnerClassId(classId: string): Promise<string> {
  const row = await db.class.findUnique({
    where: { id: classId },
    select: { id: true, curriculumClassId: true },
  });
  if (!row?.curriculumClassId || row.curriculumClassId === row.id) {
    return classId;
  }

  const owner = await db.class.findUnique({
    where: { id: row.curriculumClassId },
    select: { id: true, curriculumClassId: true },
  });
  if (!owner || owner.curriculumClassId) return classId;
  return owner.id;
}

/**
 * Every active class-subject pair, with each class that shares a curriculum
 * also listing the owner's pairs. Used by pickers that only know pairs.
 */
export async function classSubjectPairs(): Promise<
  { classId: string; subjectId: string }[]
> {
  const [links, aliases] = await Promise.all([
    db.classSubject.findMany({
      where: { isActive: true },
      select: { classId: true, subjectId: true },
    }),
    db.class.findMany({
      where: { curriculumClassId: { not: null } },
      select: { id: true, curriculumClassId: true },
    }),
  ]);

  const pairs = new Map<string, { classId: string; subjectId: string }>();
  for (const link of links) {
    pairs.set(`${link.classId}:${link.subjectId}`, link);
  }
  for (const alias of aliases) {
    if (!alias.curriculumClassId) continue;
    for (const link of links) {
      if (link.classId !== alias.curriculumClassId) continue;
      const key = `${alias.id}:${link.subjectId}`;
      if (!pairs.has(key)) {
        pairs.set(key, { classId: alias.id, subjectId: link.subjectId });
      }
    }
  }
  return Array.from(pairs.values());
}

/** The owner plus every class that shares its curriculum. */
export async function curriculumClassIds(classId: string): Promise<string[]> {
  const owner = await curriculumOwnerClassId(classId);
  const aliases = await db.class.findMany({
    where: { curriculumClassId: owner },
    select: { id: true },
  });
  return Array.from(new Set([owner, classId, ...aliases.map((row) => row.id)]));
}

/** The class-subject link a class reads its chapters from. */
export async function resolveClassSubject(classId: string, subjectId: string) {
  const owner = await curriculumOwnerClassId(classId);
  return db.classSubject.findUnique({
    where: { classId_subjectId: { classId: owner, subjectId } },
    select: {
      id: true,
      classId: true,
      subjectId: true,
      subjectCode: true,
      isActive: true,
    },
  });
}

/**
 * Validates a class → class-subject pair for a write. The chosen class may be
 * an alias of the link's class; the link's class is what gets stored.
 */
export async function resolveClassSubjectForWrite(
  classId: string,
  classSubjectId: string,
): Promise<
  | { ok: true; link: { id: string; classId: string; subjectId: string } }
  | { ok: false; error: string }
> {
  const link = await db.classSubject.findFirst({
    where: {
      id: classSubjectId,
      isActive: true,
      class: { isActive: true },
      subject: { isActive: true },
    },
    select: { id: true, classId: true, subjectId: true },
  });
  if (!link) {
    return { ok: false, error: "That class and subject pairing is not available." };
  }

  if (link.classId !== classId) {
    const group = await curriculumClassIds(classId);
    if (!group.includes(link.classId)) {
      return { ok: false, error: "That class and subject pairing is not available." };
    }
  }

  return { ok: true, link };
}

export async function validateCurriculumAlias(
  aliasId: string,
  ownerId: string | null,
): Promise<{ ok: true; ownerId: string | null } | { ok: false; error: string }> {
  if (!ownerId || ownerId === aliasId) {
    return ownerId
      ? { ok: false, error: "A class cannot share its own curriculum." }
      : { ok: true, ownerId: null };
  }

  const [owner, alias] = await Promise.all([
    db.class.findUnique({
      where: { id: ownerId },
      select: { id: true, curriculumClassId: true },
    }),
    db.class.findUnique({
      where: { id: aliasId },
      select: {
        id: true,
        curriculumClassId: true,
        _count: { select: { curriculumAliases: true } },
      },
    }),
  ]);

  if (!owner) {
    return { ok: false, error: "The class to share from could not be found." };
  }
  if (!alias) return { ok: false, error: "That class could not be found." };
  if (owner.curriculumClassId) {
    return {
      ok: false,
      error:
        "That class already shares another class's curriculum. Choose the class it shares from instead.",
    };
  }
  if (alias._count.curriculumAliases > 0) {
    return {
      ok: false,
      error:
        "Another class already shares this class's curriculum. Point those classes at the new source first.",
    };
  }

  return { ok: true, ownerId: owner.id };
}

/**
 * True when the chapter belongs to this class's curriculum — its own or the
 * one it shares, since a class that shares a curriculum reads the owner's
 * chapters.
 */
export async function chapterInClassCurriculum(
  chapterId: string,
  classId: string,
  subjectId: string,
): Promise<boolean> {
  const classIds = await curriculumClassIds(classId);
  const found = await db.chapter.count({
    where: {
      id: chapterId,
      classSubject: { classId: { in: classIds }, subjectId },
    },
  });
  return found > 0;
}

/**
 * Every chapter id an item points at must belong to the class·subject the item
 * is saved under, so a section cannot mix in another subject's chapters.
 */
export async function chaptersBelongTo(
  chapterIds: string[],
  classSubjectId: string,
): Promise<boolean> {
  const wanted = Array.from(new Set(chapterIds));
  if (wanted.length === 0) return true;
  const found = await db.chapter.count({
    where: { id: { in: wanted }, classSubjectId },
  });
  return found === wanted.length;
}
