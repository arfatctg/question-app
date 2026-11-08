import {
    callProvider,
    describeTransportError,
    loadAiConfig,
} from "@/lib/ai/provider";
import { readDrafts } from "@/lib/ai/extract";
import {
    clampGenerationAmount,
    type GenerationType,
} from "@/lib/generation-request";
import type {
    QuestionDraft,
    QuestionLanguageValue,
} from "@/lib/questions";

export type GenerationInput = {
    className: string;
    subjectName: string;
    type: GenerationType;
    amount: number;
    language: QuestionLanguageValue;
    chapters: { title: string; text: string }[];
    truncated?: boolean;
};

export type GenerateResult =
    | {
          ok: true;
          drafts: QuestionDraft[];
          provider: string;
          model: string;
          tokensUsed: number | null;
      }
    | { ok: false; error: string; provider?: string; model?: string };

const LANGUAGE_RULE: Record<QuestionLanguageValue, string> = {
    BN: "Write every question in Bangla, the language of the chapters. Never translate the chapter into English.",
    EN: "Write every question in English, the language of the chapters.",
    MIXED:
        "Write every question in the same mix of Bangla and English the chapters use. Keep technical terms in the language the chapter uses.",
};

const CQ_SAMPLE = `{"type":"CQ","language":"BN","stem":"the passage, data, picture reference or instruction for the question","options":[],"correctIndex":0,"parts":[{"key":"a","text":"first part","marks":1,"answer":"","options":[],"correctIndex":-1},{"key":"b","text":"second part","marks":2,"answer":"","options":[],"correctIndex":-1}],"marks":10}`;

const MCQ_SAMPLE = `{"type":"MCQ","language":"BN","stem":"the question","options":["first option","second option","third option","fourth option"],"correctIndex":0,"explanation":"","parts":[],"marks":1}`;

export function buildGenerationPrompt(input: GenerationInput) {
    const type = input.type;
    const amount = clampGenerationAmount(input.amount);

    const rules =
        type === "MCQ"
            ? `- Each question has exactly four options, all four filled in, and exactly one of them is correct. Set "correctIndex" to 0, 1, 2 or 3 for the correct option.
- The three wrong options must be plausible and similar in length to the correct one, and must not be true according to the chapters.
- Never use "all of the above", "none of the above", "both A and B" or any option that refers to the other options.
- Leave "parts" empty and leave "explanation" empty.`
            : `- Each question has a stem (a passage, a table, a picture reference or an instruction) and 1 to 4 lettered parts a, b, c, d.
- The marks of all parts must add up to 10. Give the easier parts 1 or 2 marks and the hardest part 3 or 4.
- Never write an answer, solution or hint for any part. Leave every "answer" empty and leave "options" empty.
- Set "correctIndex" to -1.`;

    return `You write practice questions for a Bangladeshi school question bank. The chapters below are the complete source: base every question on them and on nothing else.

Return one JSON object and nothing else:
{"questions":[${type === "MCQ" ? MCQ_SAMPLE : CQ_SAMPLE}]}

Write exactly ${amount} ${type === "MCQ" ? "multiple-choice (MCQ)" : "creative (CQ)"} question${amount === 1 ? "" : "s"} for Class ${input.className}, subject ${input.subjectName}.

Rules:
- Every question must be answerable from the chapter text below. Never use outside knowledge, and never state a fact, date, name or number the chapters do not give.
- ${LANGUAGE_RULE[input.language]}
- Spread the questions across the chapters in proportion to their length. No two questions may test the same fact.
${rules}
- Do not ask about page numbers, chapter titles, figure numbers, exercise numbers or anything that only makes sense while looking at the printed page.
- Use plain text. Write subscripts and superscripts as <sub>...</sub> and <sup>...</sup>.
- Set "type" to "${type}" and "language" to "${input.language}" on every question.
${input.truncated ? "- Some chapters were shortened to fit; use only the text that is present.\n" : ""}
${input.chapters
    .map(
        (chapter) =>
            `=== Chapter: ${chapter.title} ===\n${chapter.text}`,
    )
    .join("\n\n")}`;
}

export async function generateQuestions(
    input: GenerationInput,
): Promise<GenerateResult> {
    const loaded = await loadAiConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error };

    const { config } = loaded;
    const amount = clampGenerationAmount(input.amount);

    let text: string;
    let tokensUsed: number | null;
    try {
        const call = await callProvider(config, {
            prompt: buildGenerationPrompt({ ...input, amount }),
        });
        if (!call.ok) {
            return {
                ok: false,
                error: call.error,
                provider: config.provider,
                model: config.model,
            };
        }
        text = call.text;
        tokensUsed = call.tokensUsed;
    } catch (error) {
        return {
            ok: false,
            error: describeTransportError(error),
            provider: config.provider,
            model: config.model,
        };
    }

    const parsed = readDrafts(text, input.language);
    if (!parsed) {
        return {
            ok: false,
            error: "The AI reply was not valid JSON. Try the same chapters again.",
            provider: config.provider,
            model: config.model,
        };
    }

    const drafts = parsed
        .filter((draft) => draft.type === input.type)
        .slice(0, amount);
    if (drafts.length === 0) {
        return {
            ok: false,
            error: `The AI reply did not contain any ${input.type} questions. Try again with fewer chapters.`,
            provider: config.provider,
            model: config.model,
        };
    }

    return {
        ok: true,
        drafts,
        provider: config.provider,
        model: config.model,
        tokensUsed,
    };
}
