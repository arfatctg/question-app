import type { QuestionDraft } from "@/lib/questions";

/**
 * Models tend to put the correct MCQ option first. Spread the correct answers
 * over A, B, C and D by moving whole options around, so each option's text
 * stays with its answer. Empty option slots keep their position, and questions
 * without a marked answer are left alone.
 */
export function spreadCorrectOptions<T extends QuestionDraft>(
    drafts: T[],
    random: () => number = Math.random,
): T[] {
    return drafts.map((draft) => {
        const { options, correctIndex } = draft;
        if (
            draft.type !== "MCQ" ||
            correctIndex < 0 ||
            correctIndex >= options.length
        ) {
            return draft;
        }

        const entries = options
            .map((text, index) => ({ text, index }))
            .filter((entry) => entry.text.trim() !== "");
        const correct = entries.find((entry) => entry.index === correctIndex);
        if (!correct || entries.length < 2) return draft;

        // Slots are the filled positions in their original order; only the
        // texts move between them.
        const slots = entries.map((entry) => entry.index);
        for (let i = entries.length - 1; i > 0; i -= 1) {
            const j = Math.floor(random() * (i + 1));
            [entries[i], entries[j]] = [entries[j], entries[i]];
        }

        const next = [...options];
        slots.forEach((slot, position) => {
            next[slot] = entries[position].text;
        });

        return {
            ...draft,
            options: next,
            correctIndex: slots[entries.indexOf(correct)],
        };
    });
}
