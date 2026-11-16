import { z } from "zod";

export const MAX_IMPORT_CHAPTERS = 200;
export const MAX_IMPORT_LESSONS = 100;
const MAX_TITLE_LENGTH = 200;

export type ImportedLesson = { title: string; titleBn: string | null };

export type ImportedChapter = {
    title: string;
    titleBn: string | null;
    lessons: ImportedLesson[];
};

export type ChapterImportResult =
    | { ok: true; chapters: ImportedChapter[] }
    | { ok: false; error: string };

const lessonSchema = z.union([
    z.string(),
    z.object({
        title: z.string(),
        titleBn: z.string().nullish(),
    }),
]);

const chapterSchema = z.object({
    title: z.string(),
    titleBn: z.string().nullish(),
    lessons: z.array(lessonSchema).nullish(),
});

const payloadSchema = z.union([
    z.array(chapterSchema),
    z.object({ chapters: z.array(chapterSchema) }),
]);

function clean(value: string) {
    return value.normalize("NFKC").replace(/\s+/g, " ").trim();
}

/** The same chapter title written two ways in the same class and subject. */
export function chapterKey(title: string) {
    return clean(title).toLocaleLowerCase();
}

function cleanOptional(value: string | null | undefined) {
    if (typeof value !== "string") return null;
    const cleaned = clean(value);
    return cleaned ? cleaned : null;
}

/**
 * Validates an import payload — a pasted JSON file or the AI's read of a
 * contents-page photo — and drops chapter titles that repeat inside it.
 */
export function coerceChapterImport(value: unknown): ChapterImportResult {
    const shape = payloadSchema.safeParse(value);
    if (!shape.success) {
        return {
            ok: false,
            error: 'Use a list of chapters, or an object shaped like {"chapters": [...]}.',
        };
    }

    const raw = Array.isArray(shape.data) ? shape.data : shape.data.chapters;
    if (raw.length === 0) {
        return { ok: false, error: "No chapters were found in this list." };
    }
    if (raw.length > MAX_IMPORT_CHAPTERS) {
        return {
            ok: false,
            error: `Add at most ${MAX_IMPORT_CHAPTERS} chapters at a time.`,
        };
    }

    const chapters: ImportedChapter[] = [];
    const seen = new Set<string>();

    for (let index = 0; index < raw.length; index += 1) {
        const entry = raw[index];
        const title = clean(entry.title);
        if (!title) {
            return { ok: false, error: `Chapter ${index + 1} needs a title.` };
        }
        if (title.length > MAX_TITLE_LENGTH) {
            return {
                ok: false,
                error: `Chapter ${index + 1}'s title is longer than ${MAX_TITLE_LENGTH} characters.`,
            };
        }

        const titleBn = cleanOptional(entry.titleBn);
        if (titleBn && titleBn.length > MAX_TITLE_LENGTH) {
            return {
                ok: false,
                error: `Chapter ${index + 1}'s Bangla title is longer than ${MAX_TITLE_LENGTH} characters.`,
            };
        }

        const key = chapterKey(title);
        if (seen.has(key)) continue;
        seen.add(key);

        const rawLessons = entry.lessons ?? [];
        if (rawLessons.length > MAX_IMPORT_LESSONS) {
            return {
                ok: false,
                error: `Chapter ${index + 1} has more than ${MAX_IMPORT_LESSONS} lessons.`,
            };
        }

        const lessons: ImportedLesson[] = [];
        for (let lessonIndex = 0; lessonIndex < rawLessons.length; lessonIndex += 1) {
            const item = rawLessons[lessonIndex];
            const lessonTitle =
                typeof item === "string" ? item : item.title;
            const lessonTitleBn =
                typeof item === "string" ? null : (item.titleBn ?? null);

            const cleaned = clean(lessonTitle);
            if (!cleaned) {
                return {
                    ok: false,
                    error: `Lesson ${lessonIndex + 1} in chapter ${index + 1} needs a title.`,
                };
            }
            if (cleaned.length > MAX_TITLE_LENGTH) {
                return {
                    ok: false,
                    error: `Lesson ${lessonIndex + 1} in chapter ${index + 1} has a title longer than ${MAX_TITLE_LENGTH} characters.`,
                };
            }

            lessons.push({ title: cleaned, titleBn: cleanOptional(lessonTitleBn) });
        }

        chapters.push({ title, titleBn, lessons });
    }

    if (chapters.length === 0) {
        return { ok: false, error: "No chapters were found in this list." };
    }

    return { ok: true, chapters };
}

export function parseChapterImport(text: string): ChapterImportResult {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        return {
            ok: false,
            error:
                'That is not valid JSON. Paste a list of chapters, or an object shaped like {"chapters": [...]}.',
        };
    }
    return coerceChapterImport(value);
}
