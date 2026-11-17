import type {
    QuestionDifficultyValue,
    QuestionLanguageValue,
} from "@/lib/questions";

export const MIN_GENERATION_AMOUNT = 1;
export const MAX_GENERATION_AMOUNT = 30;

export type GenerationType = "CQ" | "MCQ";

/** Whether the typed count is for the whole run or for each chapter. */
export type AmountMode = "total" | "perChapter";

export function effectiveGenerationAmount(
    amount: number,
    mode: AmountMode,
    chapterCount: number,
) {
    return mode === "perChapter" ? amount * Math.max(0, chapterCount) : amount;
}

export function clampGenerationAmount(value: number) {
    if (!Number.isFinite(value)) return MIN_GENERATION_AMOUNT;
    return Math.min(
        MAX_GENERATION_AMOUNT,
        Math.max(MIN_GENERATION_AMOUNT, Math.floor(value)),
    );
}

export type GenerationRequest = {
    chapterIds: string[];
    type: GenerationType;
    amount: number;
};

export type GenerationRequestInput = {
    chapterIds: unknown[];
    /** The chapters of the chosen subject that carry text, in book order. */
    availableChapterIds: string[];
    type: unknown;
    amount: unknown;
};

/**
 * Validates what the picker sent. The action has already resolved the subject's
 * chapters, so a chapter from another subject or another book is rejected here.
 */
export function parseGenerationRequest(
    input: GenerationRequestInput,
):
    | { ok: true; data: GenerationRequest }
    | { ok: false; error: string } {
    const chapterIds = Array.from(
        new Set(
            input.chapterIds
                .filter((value): value is string => typeof value === "string")
                .map((value) => value.trim())
                .filter(Boolean),
        ),
    );
    if (chapterIds.length === 0) {
        return { ok: false, error: "Choose at least one chapter to generate from." };
    }

    const available = new Set(input.availableChapterIds);
    if (chapterIds.some((id) => !available.has(id))) {
        return {
            ok: false,
            error: "One of the chosen chapters is not in this subject's books.",
        };
    }

    const type = typeof input.type === "string" ? input.type.trim().toUpperCase() : "";
    if (type !== "CQ" && type !== "MCQ") {
        return { ok: false, error: "Choose CQ or MCQ." };
    }

    const rawAmount =
        typeof input.amount === "number"
            ? input.amount
            : typeof input.amount === "string"
              ? Number(input.amount.trim())
              : Number.NaN;
    if (
        !Number.isInteger(rawAmount) ||
        rawAmount < MIN_GENERATION_AMOUNT ||
        rawAmount > MAX_GENERATION_AMOUNT
    ) {
        return {
            ok: false,
            error: `Choose between ${MIN_GENERATION_AMOUNT} and ${MAX_GENERATION_AMOUNT} questions.`,
        };
    }

    return { ok: true, data: { chapterIds, type, amount: rawAmount } };
}

/** "AUTO" lets the model mix levels; the other three force one level. */
export type DifficultyChoice = "AUTO" | QuestionDifficultyValue;

export type CurriculumGenerationRequest = {
    chapterIds: string[];
    /** Empty means the whole of each chosen chapter. */
    lessonIds: string[];
    type: GenerationType;
    amount: number;
    amountMode: AmountMode;
    language: QuestionLanguageValue;
    webSearch: boolean;
    difficulty: DifficultyChoice;
};

export type CurriculumGenerationRequestInput = {
    chapterIds: unknown[];
    /** The taxonomy chapters of the chosen subject, in syllabus order. */
    availableChapterIds: string[];
    lessonIds?: unknown[];
    /** Every lesson of the subject and the chapter it sits in. */
    availableLessons?: { lessonId: string; chapterId: string }[];
    type: unknown;
    amount: unknown;
    /** "perChapter" multiplies the amount by the chosen chapter count. */
    amountMode?: unknown;
    language: unknown;
    webSearch: unknown;
    difficulty?: unknown;
};

/** Validates what the curriculum picker sent; chapter ids must belong to the subject. */
export function parseCurriculumGenerationRequest(
    input: CurriculumGenerationRequestInput,
):
    | { ok: true; data: CurriculumGenerationRequest }
    | { ok: false; error: string } {
    const chapterIds = Array.from(
        new Set(
            input.chapterIds
                .filter((value): value is string => typeof value === "string")
                .map((value) => value.trim())
                .filter(Boolean),
        ),
    );
    if (chapterIds.length === 0) {
        return { ok: false, error: "Choose at least one chapter to generate from." };
    }

    const available = new Set(input.availableChapterIds);
    if (chapterIds.some((id) => !available.has(id))) {
        return {
            ok: false,
            error: "One of the chosen chapters is not in this subject.",
        };
    }

    const lessonIds = Array.from(
        new Set(
            (input.lessonIds ?? [])
                .filter((value): value is string => typeof value === "string")
                .map((value) => value.trim())
                .filter(Boolean),
        ),
    );
    if (lessonIds.length > 0) {
        const chapterByLesson = new Map(
            (input.availableLessons ?? []).map((lesson) => [
                lesson.lessonId,
                lesson.chapterId,
            ]),
        );
        const chosenChapters = new Set(chapterIds);
        for (const lessonId of lessonIds) {
            const chapterId = chapterByLesson.get(lessonId);
            if (!chapterId || !chosenChapters.has(chapterId)) {
                return {
                    ok: false,
                    error: "That lesson does not belong to the chosen chapter.",
                };
            }
        }
    }

    const type = typeof input.type === "string" ? input.type.trim().toUpperCase() : "";
    if (type !== "CQ" && type !== "MCQ") {
        return { ok: false, error: "Choose CQ or MCQ." };
    }

    const rawAmount =
        typeof input.amount === "number"
            ? input.amount
            : typeof input.amount === "string"
              ? Number(input.amount.trim())
              : Number.NaN;
    if (
        !Number.isInteger(rawAmount) ||
        rawAmount < MIN_GENERATION_AMOUNT ||
        rawAmount > MAX_GENERATION_AMOUNT
    ) {
        return {
            ok: false,
            error: `Choose between ${MIN_GENERATION_AMOUNT} and ${MAX_GENERATION_AMOUNT} questions.`,
        };
    }

    const rawMode =
        typeof input.amountMode === "string"
            ? input.amountMode.trim().toLowerCase()
            : "";
    const amountMode: AmountMode =
        rawMode === "perchapter" || rawMode === "per-chapter" || rawMode === "chapter"
            ? "perChapter"
            : "total";

    const language =
        typeof input.language === "string"
            ? input.language.trim().toUpperCase()
            : "";
    if (language !== "BN" && language !== "EN" && language !== "MIXED") {
        return { ok: false, error: "Choose Bangla, English or a mix." };
    }

    const webSearch =
        input.webSearch === true ||
        input.webSearch === "on" ||
        input.webSearch === "1" ||
        input.webSearch === "true";

    const rawDifficulty =
        typeof input.difficulty === "string"
            ? input.difficulty.trim().toUpperCase()
            : "";
    const difficulty: DifficultyChoice =
        rawDifficulty === "EASY" ||
        rawDifficulty === "MEDIUM" ||
        rawDifficulty === "HARD"
            ? rawDifficulty
            : "AUTO";

    return {
        ok: true,
        data: {
            chapterIds,
            lessonIds,
            type,
            amount: rawAmount,
            amountMode,
            language,
            webSearch,
            difficulty,
        },
    };
}
