import { db } from "@/lib/db";
import { publishedBookWhere } from "@/lib/books/visibility";
import type { CurriculumQuestionType } from "@/lib/generation-request";
import { isPrimaryLevel } from "@/lib/group-kinds";
import { sectionTypesForClassSubject } from "@/lib/section-types";
import { curriculumOwnerClassId } from "@/lib/taxonomy-alias";

/** How much book text one generation run may send to the provider. */
export const MAX_SOURCE_CHARS = 90_000;

export type SourceClass = {
  id: string;
  name: string;
  nameBn: string;
  level: number;
};

export type SourceSubject = {
  classSubjectId: string;
  subjectId: string;
  name: string;
  nameBn: string;
};

export type SourceChapter = {
  id: string;
  title: string;
  titleBn: string | null;
  pageCount: number;
  bookId: string;
  bookTitle: string;
  language: "BN" | "EN" | "MIXED";
  chapterId: string | null;
};

/**
 * Classes whose own subjects have a published book, plus classes that share
 * another class's curriculum where that owner does.
 */
export async function listSourceClasses(): Promise<SourceClass[]> {
  const rows = await db.class.findMany({
    where: { isActive: true },
    orderBy: { level: "asc" },
    select: {
      id: true,
      level: true,
      name: true,
      nameBn: true,
      curriculumClassId: true,
      subjects: {
        where: {
          isActive: true,
          books: { some: publishedBookWhere() },
        },
        select: { id: true },
      },
    },
  });

  const eligible = new Set(
    rows.filter((row) => row.subjects.length > 0).map((row) => row.id),
  );
  return rows
    .filter(
      (row) =>
        row.subjects.length > 0 ||
        (row.curriculumClassId ? eligible.has(row.curriculumClassId) : false),
    )
    .map((row) => ({
      id: row.id,
      name: row.name,
      nameBn: row.nameBn,
      level: row.level,
    }));
}

export async function listSourceSubjects(
  classId: string,
): Promise<SourceSubject[]> {
  const links = await db.classSubject.findMany({
    where: {
      classId: await curriculumOwnerClassId(classId),
      isActive: true,
      subject: { isActive: true },
      books: { some: publishedBookWhere() },
    },
    orderBy: { subject: { name: "asc" } },
    select: {
      id: true,
      subject: { select: { id: true, name: true, nameBn: true } },
    },
  });

  return links.map((link) => ({
    classSubjectId: link.id,
    subjectId: link.subject.id,
    name: link.subject.name,
    nameBn: link.subject.nameBn,
  }));
}

/** Chapters of the subject's published books, in book and page order. */
export async function listSourceChapters(
  classSubjectId: string,
): Promise<SourceChapter[]> {
  const books = await db.book.findMany({
    where: { classSubjectId, ...publishedBookWhere() },
    orderBy: { order: "asc" },
    select: {
      id: true,
      title: true,
      language: true,
      chapters: {
        orderBy: { order: "asc" },
        select: {
          id: true,
          title: true,
          titleBn: true,
          chapterId: true,
          _count: { select: { pages: true } },
        },
      },
    },
  });

  return books.flatMap((book) =>
    book.chapters.map((chapter) => ({
      id: chapter.id,
      title: chapter.title,
      titleBn: chapter.titleBn,
      pageCount: chapter._count.pages,
      bookId: book.id,
      bookTitle: book.title,
      language: book.language,
      chapterId: chapter.chapterId,
    })),
  );
}

/** Classes with at least one active subject, for question generation without books. */
export async function listTaxonomyClasses(): Promise<SourceClass[]> {
  const rows = await db.class.findMany({
    where: { isActive: true },
    orderBy: { level: "asc" },
    select: {
      id: true,
      level: true,
      name: true,
      nameBn: true,
      curriculumClassId: true,
      subjects: {
        where: { isActive: true, subject: { isActive: true } },
        select: { id: true },
      },
    },
  });

  const eligible = new Set(
    rows.filter((row) => row.subjects.length > 0).map((row) => row.id),
  );
  return rows
    .filter(
      (row) =>
        row.subjects.length > 0 ||
        (row.curriculumClassId ? eligible.has(row.curriculumClassId) : false),
    )
    .map((row) => ({
      id: row.id,
      name: row.name,
      nameBn: row.nameBn,
      level: row.level,
    }));
}

/**
 * The active question types the registry offers for a class and subject. The
 * generate picker lists these as checkboxes; each one also decides the JSON
 * shape the AI is asked to write.
 */
export async function listCurriculumQuestionTypes(
  classSubjectId: string,
): Promise<CurriculumQuestionType[]> {
  const link = await db.classSubject.findFirst({
    where: { id: classSubjectId, isActive: true, subject: { isActive: true } },
    select: {
      classId: true,
      subjectId: true,
      class: { select: { level: true } },
    },
  });
  if (!link) return [];

  const types = await sectionTypesForClassSubject(link.classId, link.subjectId);
  // Primary subjects carry the whole generic seed set as targets; once a class
  // and subject has its own selected types, offer only those, as 6–12 do.
  const offered =
    isPrimaryLevel(link.class.level) &&
    types.some((type) => type.defaultSelected)
      ? types.filter((type) => type.defaultSelected)
      : types;
  return offered.map((type) => ({
    key: type.key,
    label: type.label,
    labelBn: type.labelBn,
    instruction: type.instruction,
    instructionBn: type.instructionBn,
    shape: type.shape,
    perItemMarks: type.perItemMarks,
    defaultChoose: type.defaultChoose,
    defaultSelected: type.defaultSelected ?? false,
  }));
}

export async function listTaxonomySubjects(
  classId: string,
): Promise<SourceSubject[]> {
  const links = await db.classSubject.findMany({
    where: {
      classId: await curriculumOwnerClassId(classId),
      isActive: true,
      subject: { isActive: true },
    },
    orderBy: { subject: { name: "asc" } },
    select: {
      id: true,
      subject: { select: { id: true, name: true, nameBn: true } },
    },
  });

  return links.map((link) => ({
    classSubjectId: link.id,
    subjectId: link.subject.id,
    name: link.subject.name,
    nameBn: link.subject.nameBn,
  }));
}

export type CurriculumLesson = {
  id: string;
  title: string;
  titleBn: string | null;
};

export type CurriculumChapter = {
  id: string;
  title: string;
  titleBn: string | null;
  lessonCount: number;
  /** Lessons in syllabus order, used to prompt the AI and to pick from. */
  lessons: CurriculumLesson[];
};

export async function listTaxonomyChapters(
  classSubjectId: string,
): Promise<CurriculumChapter[]> {
  const chapters = await db.chapter.findMany({
    where: { classSubjectId },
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
  });

  return chapters.map((chapter) => ({
    id: chapter.id,
    title: chapter.title,
    titleBn: chapter.titleBn,
    lessonCount: chapter.lessons.length,
    lessons: chapter.lessons,
  }));
}

/** The subset of `chapterIds` that live in a published book of this subject. */
export async function filterChapterIds(
  classSubjectId: string,
  chapterIds: string[],
): Promise<string[]> {
  if (chapterIds.length === 0) return [];
  const rows = await db.bookChapter.findMany({
    where: {
      id: { in: chapterIds },
      book: { classSubjectId, ...publishedBookWhere() },
    },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

/**
 * Splits `budget` between texts so that a long chapter cannot consume the whole
 * allowance while short ones still hand their unused share back to the pool.
 */
export function allocateChars(lengths: number[], budget: number): number[] {
  const take = lengths.map(() => 0);
  let left = budget;
  let active = lengths.map((_, index) => index).filter((i) => lengths[i] > 0);

  while (left > 0 && active.length > 0) {
    const share = Math.floor(left / active.length);
    if (share <= 0) break;

    const next: number[] = [];
    for (const index of active) {
      const got = Math.min(share, lengths[index] - take[index], left);
      take[index] += got;
      left -= got;
      if (take[index] < lengths[index]) next.push(index);
    }
    active = next;
  }

  return take;
}

function cutAtWord(text: string, limit: number) {
  if (text.length <= limit) return text;
  const slice = text.slice(0, limit);
  const space = slice.lastIndexOf(" ");
  return space > limit - 200 ? slice.slice(0, space) : slice;
}

export type LoadedChapter = { title: string; text: string };

export type ChapterText = {
  chapters: LoadedChapter[];
  characters: number;
  truncated: boolean;
};

export async function loadChapterText(
  chapterIds: string[],
  budget: number = MAX_SOURCE_CHARS,
): Promise<ChapterText> {
  if (chapterIds.length === 0) {
    return { chapters: [], characters: 0, truncated: false };
  }

  const rows = await db.bookChapter.findMany({
    where: { id: { in: chapterIds } },
    select: {
      id: true,
      title: true,
      titleBn: true,
      pages: {
        orderBy: { order: "asc" },
        select: { plainText: true },
      },
    },
  });

  const chapters = rows.map((row) => {
    const title = row.titleBn?.trim() || row.title;
    const text = row.pages
      .map((page) => page.plainText.trim())
      .filter(Boolean)
      .join("\n\n");
    return { title, text };
  });

  const allowed = allocateChars(
    chapters.map((chapter) => chapter.text.length),
    budget,
  );

  let characters = 0;
  let truncated = false;
  const loaded = chapters.map((chapter, index) => {
    const text = cutAtWord(chapter.text, allowed[index]);
    if (text.length < chapter.text.length) truncated = true;
    characters += text.length;
    return { title: chapter.title, text };
  });

  return {
    chapters: loaded.filter((chapter) => chapter.text.length > 0),
    characters,
    truncated,
  };
}
