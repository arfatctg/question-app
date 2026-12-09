import type { SectionShape } from "@/lib/group-kinds";
import type {
    QuestionDifficultyValue,
    QuestionLanguageValue,
} from "@/lib/questions";

export const MIN_GENERATION_AMOUNT = 1;
export const MAX_GENERATION_AMOUNT = 30;
/** A run never asks the provider for more questions than this in total. */
export const MAX_GENERATION_TOTAL = 120;
/** Box-style gap questions come with this many words and gaps. */
export const BOX_ITEM_COUNTS = [5, 10] as const;
export type BoxItemCount = (typeof BOX_ITEM_COUNTS)[number];

export function isBoxItemCount(value: number): value is BoxItemCount {
    return (BOX_ITEM_COUNTS as readonly number[]).includes(value);
}

/** The letter type writes either an informal letter or an application. */
export const LETTER_MODES = ["letter", "application"] as const;
export type LetterMode = (typeof LETTER_MODES)[number];

export function isLetterMode(value: unknown): value is LetterMode {
    return (
        typeof value === "string" &&
        (LETTER_MODES as readonly string[]).includes(value)
    );
}

function isLetterTypeKey(key: string) {
    return key.trim().toLowerCase().replace(/[\s-]+/g, "_") === "letter";
}

/**
 * The SSC English 2nd Paper composition carries 20 marks; the shared essay
 * registry row stores the 10 marks the Bangla রচনা prints.
 */
export const ENGLISH_COMPOSITION_MARKS = 20;

/** Whether a registry type is the essay/composition written type. */
export function isEssayType(type: { key: string } | null | undefined) {
    if (!type) return false;
    const key = type.key.trim().toLowerCase().replace(/[\s-]+/g, "_");
    return key === "essay" || key === "composition";
}

/** The marks an essay/composition type prints for a subject. */
export function essayTypeMarks(
    type: { key: string; perItemMarks: number },
    subjectName: string | null | undefined,
) {
    return isEssayType(type) && /english\s*(2nd|second)\s*paper/i.test(subjectName ?? "")
        ? ENGLISH_COMPOSITION_MARKS
        : type.perItemMarks;
}

/** The registry data the curriculum prompt needs for one question type. */
export type CurriculumQuestionType = {
    key: string;
    label: string;
    labelBn: string;
    instruction: string;
    instructionBn: string;
    shape: SectionShape;
    perItemMarks: number;
    defaultChoose: number;
    /** Whether this class+subject preselected the type in the picker. */
    defaultSelected?: boolean;
};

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

function readAmount(value: unknown) {
    const amount =
        typeof value === "number"
            ? value
            : typeof value === "string"
              ? Number(value.trim())
              : Number.NaN;
    return Number.isInteger(amount) ? amount : null;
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

export type GenerationSelection = {
    key: string;
    amount: number;
    /** Box-style gap questions only: how many words and gaps per question. */
    itemCount?: BoxItemCount;
    /** The letter type only: write an informal letter or a formal application. */
    letterMode?: LetterMode;
};

export type CurriculumGenerationRequest = {
    chapterIds: string[];
    /** Empty means the whole of each chosen chapter. */
    lessonIds: string[];
    /** One entry per checked question type, each with its own count. */
    types: GenerationSelection[];
    /**
     * Set only when the class+subject has no configured types and the legacy
     * CQ/MCQ pill was used. Such runs keep the old prompt and default type.
     */
    fallbackType: GenerationType | null;
    amountMode: AmountMode;
    language: QuestionLanguageValue;
    webSearch: boolean;
    difficulty: DifficultyChoice;
};

/** The number of questions one run writes across every selected type. */
export function totalGenerationAmount(
    types: GenerationSelection[],
    mode: AmountMode,
    chapterCount: number,
) {
    const perType = types.reduce((sum, selection) => sum + selection.amount, 0);
    return mode === "perChapter" ? perType * Math.max(0, chapterCount) : perType;
}

export type CurriculumGenerationRequestInput = {
    chapterIds: unknown[];
    /** The taxonomy chapters of the chosen subject, in syllabus order. */
    availableChapterIds: string[];
    lessonIds?: unknown[];
    /** Every lesson of the subject and the chapter it sits in. */
    availableLessons?: { lessonId: string; chapterId: string }[];
    /** Keys of the question types the registry offers for this class+subject. */
    availableTypes?: string[];
    /** One entry per checked type; the legacy fields are used when this is empty. */
    selections?: {
        key: unknown;
        amount: unknown;
        itemCount?: unknown;
        letterMode?: unknown;
    }[];
    type?: unknown;
    amount?: unknown;
    /** "perChapter" multiplies every type's amount by the chosen chapter count. */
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

    const rawMode =
        typeof input.amountMode === "string"
            ? input.amountMode.trim().toLowerCase()
            : "";
    const amountMode: AmountMode =
        rawMode === "perchapter" || rawMode === "per-chapter" || rawMode === "chapter"
            ? "perChapter"
            : "total";

    const selections = (input.selections ?? [])
        .map((entry) => ({
            key: typeof entry.key === "string" ? entry.key.trim() : "",
            amount: entry.amount,
            itemCount: entry.itemCount,
            letterMode: entry.letterMode,
        }))
        .filter((entry) => entry.key.length > 0);

    let types: GenerationSelection[] = [];
    let fallbackType: GenerationType | null = null;

    if (selections.length > 0) {
        const available = new Set(input.availableTypes ?? []);
        const seen = new Set<string>();
        for (const selection of selections) {
            if (seen.has(selection.key)) continue;
            seen.add(selection.key);
            if (!available.has(selection.key)) {
                return {
                    ok: false,
                    error:
                        "One of the chosen question types is not offered for this class and subject.",
                };
            }
            const amount = readAmount(selection.amount);
            if (
                amount === null ||
                amount < MIN_GENERATION_AMOUNT ||
                amount > MAX_GENERATION_AMOUNT
            ) {
                return {
                    ok: false,
                    error: `Choose between ${MIN_GENERATION_AMOUNT} and ${MAX_GENERATION_AMOUNT} questions for each question type.`,
                };
            }
            const rawItemCount = selection.itemCount;
            let itemCount: BoxItemCount | undefined;
            if (
                rawItemCount !== undefined &&
                rawItemCount !== null &&
                rawItemCount !== ""
            ) {
                const parsedItemCount = readAmount(rawItemCount);
                if (
                    parsedItemCount === null ||
                    !isBoxItemCount(parsedItemCount)
                ) {
                    return {
                        ok: false,
                        error: "Choose 5 or 10 words in the box.",
                    };
                }
                itemCount = parsedItemCount;
            }
            let letterMode: LetterMode | undefined;
            if (isLetterTypeKey(selection.key)) {
                const rawLetterMode =
                    typeof selection.letterMode === "string"
                        ? selection.letterMode.trim().toLowerCase()
                        : "";
                if (rawLetterMode !== "") {
                    if (!isLetterMode(rawLetterMode)) {
                        return {
                            ok: false,
                            error: "Choose letter or application.",
                        };
                    }
                    letterMode = rawLetterMode;
                }
            }
            types.push(
                itemCount === undefined
                    ? letterMode === undefined
                        ? { key: selection.key, amount }
                        : { key: selection.key, amount, letterMode }
                    : letterMode === undefined
                      ? { key: selection.key, amount, itemCount }
                      : { key: selection.key, amount, itemCount, letterMode },
            );
        }
    } else {
        // The subject has no configured types: keep the CQ/MCQ pill working.
        const type =
            typeof input.type === "string" ? input.type.trim().toUpperCase() : "";
        if (type !== "CQ" && type !== "MCQ") {
            return { ok: false, error: "Choose at least one question type." };
        }
        const amount = readAmount(input.amount);
        if (
            amount === null ||
            amount < MIN_GENERATION_AMOUNT ||
            amount > MAX_GENERATION_AMOUNT
        ) {
            return {
                ok: false,
                error: `Choose between ${MIN_GENERATION_AMOUNT} and ${MAX_GENERATION_AMOUNT} questions.`,
            };
        }
        types = [{ key: "", amount }];
        fallbackType = type;
    }

    if (
        totalGenerationAmount(types, amountMode, chapterIds.length) >
        MAX_GENERATION_TOTAL
    ) {
        return {
            ok: false,
            error: `Choose fewer questions: one run can write up to ${MAX_GENERATION_TOTAL}.`,
        };
    }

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
            types,
            fallbackType,
            amountMode,
            language,
            webSearch,
            difficulty,
        },
    };
}
