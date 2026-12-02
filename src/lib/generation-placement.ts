export type ChapterLike = {
    id: string;
    title: string;
    titleBn?: string | null;
};

function normalizeTitle(value: string) {
    return value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Reads the chapter the model said a question came from: the 1-based number of
 * the chapter list it was given, or the chapter's title. Anything else leaves
 * the question unplaced so the reviewer picks a chapter themselves.
 */
export function resolveChapterRef(
    chapters: ChapterLike[],
    ref: string | null | undefined,
): string | null {
    const text = typeof ref === "string" ? ref.trim() : "";
    if (!text) return null;

    const numeric = Number(text.replace(/^chapter\s*/i, "").trim());
    if (Number.isInteger(numeric) && numeric >= 1 && numeric <= chapters.length) {
        return chapters[numeric - 1].id;
    }

    const key = normalizeTitle(text);
    const match = chapters.find(
        (chapter) =>
            normalizeTitle(chapter.title) === key ||
            (chapter.titleBn ? normalizeTitle(chapter.titleBn) === key : false),
    );
    return match?.id ?? null;
}

/**
 * A chapter only gets a lesson of its own when the run picked exactly one
 * lesson of it; several lessons cannot be told apart from the question alone.
 */
export function lessonForChapter(
    chapter: { lessons: { id: string }[] },
    chosenLessonIds: Set<string>,
): string | null {
    const picked = chapter.lessons.filter((lesson) =>
        chosenLessonIds.has(lesson.id),
    );
    return picked.length === 1 ? picked[0].id : null;
}
