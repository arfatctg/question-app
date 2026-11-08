export const MIN_GENERATION_AMOUNT = 1;
export const MAX_GENERATION_AMOUNT = 30;

export type GenerationType = "CQ" | "MCQ";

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
