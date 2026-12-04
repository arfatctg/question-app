import { buildFingerprint } from "@/lib/question-fingerprint";
import { type GroupItem, type GroupKindDef } from "@/lib/group-kinds";
import {
    resolveChapterRef,
    type ChapterLike,
} from "@/lib/generation-placement";
import {
    CQ_PART_ALPHABET,
    MAX_GAP_ANSWERS,
    MAX_GROUP_ITEMS,
    MATCHING_COLUMNS_MAX_COLUMNS,
    MATCHING_COLUMNS_MAX_ROWS,
    matchingGridWidth,
    SENTENCE_ORDER_MAX,
    SENTENCE_ORDER_MIN,
    TABLE_COMPLETION_MAX_COLUMNS,
    TABLE_COMPLETION_MAX_ROWS,
    cqPartKey,
    normalizeForCompare,
    sanitizeRichHtml,
    stripHtml,
    validateQuestionDraft,
    type QuestionDraft,
    type QuestionDraftPart,
    type QuestionDifficultyValue,
    type QuestionLanguageValue,
    type MatchingColumns,
    type QuestionTypeValue,
    type SentenceOrder,
    type TableCell,
    type TableCompletion,
} from "@/lib/questions";
import { sentenceOrderFromStory } from "@/lib/paper-groups";
import {
    callProvider,
    describeTransportError,
    loadAiConfig,
    readJson,
} from "@/lib/ai/provider";
import {
    IMAGE_CAPTURE_PROMPT,
    imageCaptureModel,
    readDraftImages,
    type DraftImage,
} from "@/lib/ai/image-capture";

export { loadAiConfig };

export type ExtractionOutput = {
    fileName: string;
    questions: ExtractedQuestion[];
    /** Batch scans keep one entry per uploaded page; legacy jobs have none. */
    pages?: ExtractionPage[];
    committedAt?: string;
    imported?: number;
    skipped?: number;
    /** Set when the scan asked the model to mark and crop pictures. */
    imageCapture?: boolean;
};

export type ExtractionPage = {
    index: number;
    fileName: string;
    mimeType: string;
    key?: string;
    url?: string;
    status: "queued" | "reading" | "done" | "failed";
    questions?: ExtractedQuestion[];
    error?: string;
    provider?: string;
    model?: string;
    tokensUsed?: number | null;
};

export type ExtractedQuestion = {
    id: string;
    draft: QuestionDraft;
    preview: string;
    valid: boolean;
    error: string | null;
    fingerprint: string | null;
    questionId: string | null;
    /** True when the question went into a paper without joining the library. */
    savedToPaper?: boolean;
    unlisted?: boolean;
    /** The chapter the reviewer should file the question under, once known. */
    chapterId?: string | null;
    lessonId?: string | null;
};

/** Every question in an extraction, revalidated against the current rules. */
export function extractionQuestions(
    output: Partial<ExtractionOutput> | null | undefined,
): ExtractedQuestion[] {
    if (!output) return [];
    const stored = Array.isArray(output.pages)
        ? output.pages.flatMap((page) =>
              Array.isArray(page.questions) ? page.questions : [],
          )
        : Array.isArray(output.questions)
          ? output.questions
          : [];
    // Stored validation predates rule changes; rebuild it so old jobs read the
    // same way as new ones.
    return stored.map((question) =>
        question.draft
            ? { ...question, ...toExtractedQuestion(question) }
            : question,
    );
}

/** Finds a question and the page that owns it (null for legacy extractions). */
export function findExtractionQuestion(
    output: Partial<ExtractionOutput>,
    questionId: string,
): { question: ExtractedQuestion; page: ExtractionPage | null } | null {
    if (Array.isArray(output.pages)) {
        for (const page of output.pages) {
            const question = (page.questions ?? []).find(
                (row) => row.id === questionId,
            );
            if (question) return { question, page };
        }
        return null;
    }
    const question = (output.questions ?? []).find(
        (row) => row.id === questionId,
    );
    return question ? { question, page: null } : null;
}

/** Writes one updated question back into its page (or the legacy array). */
export function replaceExtractionQuestion(
    output: Partial<ExtractionOutput>,
    question: ExtractedQuestion,
): ExtractionOutput {
    if (Array.isArray(output.pages)) {
        return {
            ...output,
            fileName: output.fileName ?? "Scanned paper",
            questions: output.pages.flatMap((page) =>
                (page.questions ?? []).map((row) =>
                    row.id === question.id ? question : row,
                ),
            ),
            pages: output.pages.map((page) => ({
                ...page,
                questions: (page.questions ?? []).map((row) =>
                    row.id === question.id ? question : row,
                ),
            })),
        };
    }
    return {
        ...output,
        fileName: output.fileName ?? "Scanned paper",
        questions: (output.questions ?? []).map((row) =>
            row.id === question.id ? question : row,
        ),
    };
}

/**
 * A batch is still reading while any page is unfinished, succeeds as soon as one
 * page produced questions, and fails only when every finished page came back empty
 * or broken.
 */
export function deriveExtractionJobStatus(
    pages: ExtractionPage[],
): "PROCESSING" | "SUCCEEDED" | "FAILED" {
    if (pages.length === 0) return "PROCESSING";
    if (
        pages.some(
            (page) => page.status === "reading" || page.status === "queued",
        )
    ) {
        return "PROCESSING";
    }
    if (pages.some((page) => (page.questions?.length ?? 0) > 0)) {
        return "SUCCEEDED";
    }
    return "FAILED";
}

/** A parsed draft that still remembers which chapter the model claimed. */
export type RawDraft = QuestionDraft & {
    chapterRef?: string | null;
    /** Picture boxes from the page, kept only for "Have image" scans. */
    images?: DraftImage[];
};

/** What a reviewer may change on a stored extraction card before committing it. */
export type ExtractionQuestionEdit = {
    stem: string;
    parts: QuestionDraftPart[];
    marks: number | null;
    options?: string[];
    correctIndex?: number;
};

function partMarks(value: unknown) {
    return typeof value === "number" && Number.isFinite(value) && value > 0
        ? Math.min(value, 100)
        : 1;
}

/** Sanitizes reviewer input and renumbers the parts a, b, c… in display order. */
export function normalizeExtractionEdit(edit: ExtractionQuestionEdit): {
    stem: string;
    parts: QuestionDraftPart[];
    marks: number | null;
    options?: string[];
    correctIndex?: number;
} {
    const kept = (Array.isArray(edit.parts) ? edit.parts : [])
        .slice(0, CQ_PART_ALPHABET.length)
        .map((part) => ({
            text: sanitizeRichHtml(part.text ?? ""),
            isMcq: part.kind === "mcq",
            marks: partMarks(part.marks),
            answer: sanitizeRichHtml(part.answer ?? ""),
            options: Array.from({ length: 4 }, (_, index) =>
                sanitizeRichHtml(part.options?.[index] ?? ""),
            ),
            correctIndex:
                Number.isInteger(part.correctIndex) &&
                part.correctIndex >= 0 &&
                part.correctIndex < 4
                    ? part.correctIndex
                    : -1,
        }))
        .filter((part) => stripHtml(part.text).length > 0);

    const parts: QuestionDraftPart[] = kept.map((part, index) => ({
        key: cqPartKey(index),
        text: part.text,
        marks: part.marks,
        answer: part.isMcq ? "" : part.answer,
        kind: part.isMcq ? "mcq" : "text",
        options: part.isMcq ? part.options : [],
        correctIndex: part.isMcq ? part.correctIndex : -1,
    }));

    const normalized = {
        stem: sanitizeRichHtml(edit.stem ?? ""),
        parts,
        marks:
            typeof edit.marks === "number" &&
            Number.isFinite(edit.marks) &&
            edit.marks > 0
                ? Math.min(edit.marks, 100)
                : null,
    };

    // MCQ options are only sent by the generation editor; extraction leaves them out.
    if (Array.isArray(edit.options)) {
        return {
            ...normalized,
            options: Array.from({ length: 4 }, (_, index) =>
                sanitizeRichHtml(edit.options?.[index] ?? ""),
            ),
            correctIndex:
                Number.isInteger(edit.correctIndex) &&
                (edit.correctIndex ?? -1) >= 0 &&
                (edit.correctIndex ?? -1) < 4
                    ? (edit.correctIndex as number)
                    : -1,
        };
    }

    return normalized;
}

export type ExtractionRequest = {
    bytes: Buffer;
    mimeType: string;
    fileName: string;
};

export type ExtractionResult =
    | {
          ok: true;
          drafts: RawDraft[];
          provider: string;
          model: string;
          tokensUsed: number | null;
      }
    | { ok: false; error: string; provider?: string; model?: string };

/** Rebuilds a stored question's validation state after its draft is edited. */
export function toExtractedQuestion({
    id,
    draft,
    questionId = null,
    chapterId = null,
    lessonId = null,
}: {
    id: string;
    draft: QuestionDraft;
    questionId?: string | null;
    chapterId?: string | null;
    lessonId?: string | null;
}): ExtractedQuestion {
    const validation = validateQuestionDraft(draft);
    const firstPart = draft.parts.find((part) => stripHtml(part.text).trim());
    const tableCompletion = draft.tableCompletion;
    const tableLabel = tableCompletion
        ? tableCompletion.caption?.trim() ||
          tableCompletion.columns.filter(Boolean).join(" · ")
        : "";
    const matchingLabel = draft.matchingColumns?.rows[0]
        ? stripHtml(draft.matchingColumns.rows[0].join(" "))
        : "";
    const orderLabel = draft.sentenceOrder?.sentences[0]
        ? stripHtml(draft.sentenceOrder.sentences[0])
        : "";
    const preview =
        stripHtml(draft.stem).slice(0, 240) ||
        draft.stem.slice(0, 240) ||
        (firstPart
            ? stripHtml(firstPart.text).slice(0, 240) ||
              firstPart.text.slice(0, 240)
            : "") ||
        tableLabel.slice(0, 240) ||
        matchingLabel.slice(0, 240) ||
        orderLabel.slice(0, 240) ||
        stripHtml(draft.passage ?? "").slice(0, 240);

    return {
        id,
        draft,
        preview,
        valid: validation.ok,
        error: validation.ok ? null : validation.error,
        fingerprint: validation.ok
            ? buildFingerprint(draft.type, validation.payload)
            : null,
        questionId,
        chapterId,
        lessonId,
    };
}

const PROMPT = `You are reading a scanned question paper or a photographed page for a Bangladeshi school question bank. Extract every question you can see, exactly as written. Never translate, correct or rephrase.

Return one JSON object and nothing else:
{"questions":[{"type":"MCQ"|"CQ","language":"BN"|"EN"|"MIXED","stem":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"","parts":[{"key":"a","text":"...","marks":1,"answer":"","options":[],"correctIndex":-1}],"marks":1}]}

Rules:
- MCQ questions have exactly four options. If the paper marks the answer (tick, bold, underline, or an answer key), set correctIndex to 0, 1, 2 or 3. If no answer is marked, set correctIndex to -1. Never guess the answer.
- CQ (creative or short-answer) questions have a stem (the passage or question) and as many parts as the paper has, labelled a, b, c and so on, each with its own text and marks. Use the marks printed beside each part; if none is printed, use 1.
- When several MCQs sit under one number and share one instruction (for example "Choose the correct answer" followed by a, b, c with four options each), return ONE CQ whose stem is that instruction and whose parts are those MCQs. Give each such part its text, its four options in "options", and correctIndex 0-3 (or -1 when no answer is marked). Leave "answer" empty for an MCQ part. A written part leaves "options" empty and may use "answer".
- A CQ with no lettered parts at all (a single instruction or project item with its own marks) has an empty "parts" array and puts its total marks in "marks".
- Bangla stays in Bangla and English stays in English. Do not transliterate.
- Keep references to pictures in the text ("Figure 1", "চিত্র-১"). Do not describe the picture.
- The stem may keep its instruction line ("Read the passage and answer the questions").
- Skip page headers, school names, margin marks, time instructions and section headings.
- Do not invent, complete or rephrase anything. If a question is cut off, extract what is visible.
- Use plain text; subscripts and superscripts may be written as <sub>...</sub> and <sup>...</sup>.
- If the file contains no questions, return {"questions":[]}.`;

export async function extractQuestions(
    request: ExtractionRequest,
    options: { captureImages?: boolean } = {},
): Promise<ExtractionResult> {
    const loaded = await loadAiConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error };

    const { config } = loaded;
    const override = options.captureImages
        ? imageCaptureModel(config.provider)
        : null;
    const model = override ?? config.model;
    const prompt = options.captureImages
        ? `${PROMPT}\n\n${IMAGE_CAPTURE_PROMPT}`
        : PROMPT;

    let text: string;
    let tokensUsed: number | null;
    try {
        const call = await callProvider(config, {
            prompt,
            attachment: request,
            ...(override ? { model: override } : {}),
        });
        if (!call.ok) {
            return {
                ok: false,
                error: call.error,
                provider: config.provider,
                model,
            };
        }
        text = call.text;
        tokensUsed = call.tokensUsed;
    } catch (error) {
        return {
            ok: false,
            error: describeTransportError(error),
            provider: config.provider,
            model,
        };
    }

    const drafts = readDrafts(text);
    if (!drafts) {
        return {
            ok: false,
            error: "The AI reply was not valid JSON. Try the file again, or use CSV import.",
            provider: config.provider,
            model,
        };
    }

    return {
        ok: true,
        drafts,
        provider: config.provider,
        model,
        tokensUsed,
    };
}

/* ------------------------------------------------------------------ */
/* Reply parsing                                                       */
/* ------------------------------------------------------------------ */

export function readDrafts(
    text: string,
    fallbackLanguage: QuestionLanguageValue = "BN",
): RawDraft[] | null {
    const parsed = readJson(text);
    if (!parsed) return null;

    const list = Array.isArray(parsed)
        ? parsed
        : parsed &&
            typeof parsed === "object" &&
            Array.isArray((parsed as { questions?: unknown }).questions)
          ? (parsed as { questions: unknown[] }).questions
          : null;
    if (!list) return null;

    return list
        .map((raw) => coerceDraft(raw, fallbackLanguage))
        .filter((draft): draft is RawDraft => draft !== null)
        .slice(0, 200);
}

function asText(value: unknown) {
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" && Number.isFinite(value))
        return String(value);
    return "";
}

function parseLanguage(value: unknown): QuestionLanguageValue {
    const key = asText(value).toUpperCase();
    if (key === "EN" || key === "ENGLISH" || key === "ENG") return "EN";
    if (key === "MIXED" || key === "BOTH") return "MIXED";
    return "BN";
}

function parseDifficulty(value: unknown): QuestionDifficultyValue | null {
    const key = asText(value).toUpperCase();
    if (key === "EASY" || key === "E") return "EASY";
    if (key === "MEDIUM" || key === "M") return "MEDIUM";
    if (key === "HARD" || key === "H") return "HARD";
    return null;
}

/** A blank cell: an object with `gap`, or a string of only underscores/dashes. */
function asTableGap(value: unknown): boolean {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const record = value as Record<string, unknown>;
        return record.gap === true || record.blank === true || record.empty === true;
    }
    const text = asText(value);
    if (!stripHtml(text)) return true;
    return /^[_—–\-\s.]+$/.test(stripHtml(text));
}

function asTableCell(value: unknown): TableCell {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const record = value as Record<string, unknown>;
        if (asTableGap(record)) return { text: "", gap: true };
        return {
            text: sanitizeRichHtml(asText(record.text ?? record.value)),
            gap: false,
        };
    }
    if (asTableGap(value)) return { text: "", gap: true };
    return { text: sanitizeRichHtml(asText(value)), gap: false };
}

/**
 * Reads the `tableCompletion` object a model returns: `{ caption, columns, rows }`
 * where a cell is `{ text, gap }` or a plain string. Returns undefined when there
 * is no usable table, so a malformed table falls back to the draft's text.
 */
function coerceTableCompletion(raw: unknown): TableCompletion | undefined {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const record = raw as Record<string, unknown>;

    const rawColumns = Array.isArray(record.columns)
        ? record.columns
        : Array.isArray(record.headers)
          ? record.headers
          : [];
    const columns = rawColumns
        .map((column) => sanitizeRichHtml(asText(column)))
        .slice(0, TABLE_COMPLETION_MAX_COLUMNS);
    const width = columns.length;
    if (width < 2) return undefined;

    const rawRows = Array.isArray(record.rows) ? record.rows : [];
    const rows: TableCell[][] = [];
    for (const rawRow of rawRows.slice(0, TABLE_COMPLETION_MAX_ROWS)) {
        const cells = Array.isArray(rawRow)
            ? rawRow
            : rawRow &&
                typeof rawRow === "object" &&
                Array.isArray((rawRow as { cells?: unknown }).cells)
              ? ((rawRow as { cells: unknown[] }).cells)
              : [];
        if (cells.length === 0) continue;
        const row = Array.from({ length: width }, (_, index) =>
            cells[index] === undefined
                ? { text: "", gap: false }
                : asTableCell(cells[index]),
        );
        if (row.every((cell) => !cell.gap && !stripHtml(cell.text))) continue;
        rows.push(row);
    }
    if (rows.length === 0) return undefined;
    if (!rows.some((row) => row.some((cell) => cell.gap))) return undefined;

    const caption = stripHtml(sanitizeRichHtml(asText(record.caption))).slice(0, 200);
    return { columns, rows, ...(caption ? { caption } : {}) };
}

/**
 * Reads the `matchingColumns` object a model returns: `{ rows }` where each row
 * holds one part per column. Returns undefined unless some row has every part,
 * so a malformed grid falls back to the draft's text.
 */
function coerceMatchingColumns(raw: unknown): MatchingColumns | undefined {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const rawRows = Array.isArray((raw as { rows?: unknown }).rows)
        ? ((raw as { rows: unknown[] }).rows)
        : [];

    const rows: string[][] = [];
    for (const rawRow of rawRows.slice(0, MATCHING_COLUMNS_MAX_ROWS)) {
        if (!Array.isArray(rawRow)) continue;
        const row = rawRow
            .slice(0, MATCHING_COLUMNS_MAX_COLUMNS)
            .map((cell) => sanitizeRichHtml(asText(cell)));
        if (row.every((cell) => !stripHtml(cell))) continue;
        rows.push(row);
    }
    const width = matchingGridWidth(rows);
    if (
        !rows.some(
            (row) =>
                row.length >= width &&
                row.every((cell) => stripHtml(cell)),
        )
    ) {
        return undefined;
    }
    return {
        rows: rows.map((row) =>
            Array.from({ length: width }, (_, index) => row[index] ?? ""),
        ),
    };
}

/**
 * Reads a story-ordering item: a `sentenceOrder` object with a `sentences`
 * array (or a bare array). The model returns the story in order, so the printed
 * scramble is derived here.
 */
function coerceSentenceOrder(raw: unknown): SentenceOrder | undefined {
    const list = Array.isArray(raw)
        ? raw
        : raw && typeof raw === "object" && Array.isArray((raw as { sentences?: unknown }).sentences)
          ? ((raw as { sentences: unknown[] }).sentences)
          : [];
    const seen = new Set<string>();
    const sentences: string[] = [];
    for (const entry of list) {
        const sentence = sanitizeRichHtml(asText(entry)).trim();
        const key = normalizeForCompare(sentence);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        sentences.push(sentence);
        if (sentences.length >= SENTENCE_ORDER_MAX) break;
    }
    if (sentences.length < SENTENCE_ORDER_MIN) return undefined;
    return sentenceOrderFromStory(sentences);
}

function coerceDraft(
    raw: unknown,
    fallbackLanguage: QuestionLanguageValue = "BN",
): RawDraft | null {
    if (!raw || typeof raw !== "object") return null;
    const record = raw as Record<string, unknown>;

    const stem = asText(record.stem ?? record.question ?? record.text);

    const chapterRef =
        asText(record.chapter ?? record.chapterNumber ?? record.chapterTitle) ||
        null;
    const images = readDraftImages(record.images);

    const rawOptions = Array.isArray(record.options)
        ? record.options.map(asText)
        : [];
    const filledOptions = rawOptions.filter((option) => option.length > 0);

    const typeValue = asText(record.type).toUpperCase();
    const type: QuestionTypeValue =
        typeValue === "CQ" || typeValue === "CREATIVE"
            ? "CQ"
            : typeValue === "MCQ"
              ? "MCQ"
              : filledOptions.length >= 2
                ? "MCQ"
                : "CQ";

    const language = parseLanguage(record.language ?? fallbackLanguage);
    const rawMarks =
        typeof record.marks === "number" &&
        Number.isFinite(record.marks) &&
        record.marks > 0
            ? Math.min(record.marks, 100)
            : null;

    if (type === "MCQ") {
        if (!stem) return null;
        const options = [0, 1, 2, 3].map((index) => rawOptions[index] ?? "");

        let correctIndex = -1;
        if (
            typeof record.correctIndex === "number" &&
            Number.isInteger(record.correctIndex) &&
            record.correctIndex >= 0 &&
            record.correctIndex <= 3
        ) {
            correctIndex = record.correctIndex;
        } else {
            const letter = asText(record.correct ?? record.answer)
                .slice(0, 1)
                .toUpperCase();
            const index = ["A", "B", "C", "D"].indexOf(letter);
            if (index >= 0) correctIndex = index;
        }

        return {
            type,
            language,
            difficulty: parseDifficulty(record.difficulty),
            stem,
            options,
            correctIndex,
            explanation: asText(record.explanation),
            parts: [],
            marks: rawMarks ?? 1,
            source: "",
            chapterRef,
            ...(images.length ? { images } : {}),
        };
    }

    const used = new Set<string>();
    const parts: QuestionDraftPart[] = (
        Array.isArray(record.parts) ? record.parts : []
    ).flatMap((part) => {
        if (!part || typeof part !== "object") return [];
        const entry = part as Record<string, unknown>;
        const partText = asText(entry.text);
        if (!partText) return [];

        let key = asText(entry.key).toLowerCase().slice(0, 1);
        if (!/^[a-z]$/.test(key) || used.has(key)) {
            key =
                CQ_PART_ALPHABET.split("").find(
                    (letter) => !used.has(letter),
                ) ?? "";
        }
        if (!key) return [];
        used.add(key);

        const marks =
            typeof entry.marks === "number" &&
            Number.isFinite(entry.marks) &&
            entry.marks > 0
                ? Math.min(entry.marks, 100)
                : 1;

        const rawOptions = Array.isArray(entry.options)
            ? entry.options.map(asText)
            : [];
        const hasOptions =
            rawOptions.filter((option) => option.length > 0).length >= 2;
        const options = [0, 1, 2, 3].map((index) => rawOptions[index] ?? "");

        let correctIndex = -1;
        if (hasOptions) {
            if (
                typeof entry.correctIndex === "number" &&
                Number.isInteger(entry.correctIndex) &&
                entry.correctIndex >= 0 &&
                entry.correctIndex <= 3
            ) {
                correctIndex = entry.correctIndex;
            } else {
                const letter = asText(entry.correct ?? entry.answer)
                    .slice(0, 1)
                    .toUpperCase();
                const index = ["A", "B", "C", "D"].indexOf(letter);
                if (index >= 0) correctIndex = index;
            }
        }

        return [
            {
                key,
                text: partText,
                marks,
                answer: hasOptions ? "" : asText(entry.answer),
                kind: hasOptions ? ("mcq" as const) : ("text" as const),
                options: hasOptions ? options : ["", "", "", ""],
                correctIndex: hasOptions ? correctIndex : -1,
            },
        ];
    });

    const tableCompletion = coerceTableCompletion(
        record.tableCompletion ?? record.table_completion,
    );
    const matchingColumns = coerceMatchingColumns(
        record.matchingColumns ?? record.matching_columns,
    );
    const sentenceOrder = coerceSentenceOrder(
        record.sentenceOrder ?? record.sentence_order,
    );

    // A registry "written" type has no stem; its prompt lives in part "a".
    // A grid or story draft carries its whole question in its own object.
    if (
        !stem &&
        parts.length === 0 &&
        !tableCompletion &&
        !matchingColumns &&
        !sentenceOrder
    ) {
        return null;
    }

    const rawGapAnswers = Array.isArray(record.gapAnswers)
        ? record.gapAnswers
        : Array.isArray(record.answers)
          ? record.answers
          : [];
    // A table's answers stay aligned with its gaps, so a blank answer holds its
    // slot; a gap-fill paragraph drops blank answers instead.
    const gapAnswers = tableCompletion
        ? rawGapAnswers.map(asText).slice(0, MAX_GAP_ANSWERS)
        : rawGapAnswers.map(asText).filter(Boolean).slice(0, MAX_GAP_ANSWERS);
    const passage = asText(record.passage);

    return {
        type,
        language,
        difficulty: parseDifficulty(record.difficulty),
        stem,
        options: [],
        correctIndex: 0,
        explanation: "",
        parts,
        marks: rawMarks ?? (sentenceOrder ? sentenceOrder.sentences.length : null),
        source: "",
        chapterRef,
        ...(passage ? { passage } : {}),
        ...(gapAnswers.some(Boolean) ? { gapAnswers } : {}),
        ...(tableCompletion ? { tableCompletion } : {}),
        ...(matchingColumns ? { matchingColumns } : {}),
        ...(sentenceOrder ? { sentenceOrder } : {}),
        ...(images.length ? { images } : {}),
    };
}

/* ------------------------------------------------------------------ */
/* Primary section items                                               */
/* ------------------------------------------------------------------ */

/**
 * Reads the items of a generated primary section. The model may answer with
 * `{"items":[…]}` or a bare array, and any field may arrive as a number or a
 * nested object, so every item is coerced and de-duplicated before use.
 */
export function readGroupItems(
    value: unknown,
    kind: GroupKindDef,
    count: number,
    {
        keepUnmarked = false,
        chapters,
    }: { keepUnmarked?: boolean; chapters?: ChapterLike[] } = {},
): GroupItem[] {
    const list = Array.isArray(value)
        ? value
        : value && typeof value === "object" && Array.isArray((value as { items?: unknown }).items)
          ? ((value as { items: unknown[] }).items)
          : [];
    if (list.length === 0) return [];

    const cap = Math.min(count, MAX_GROUP_ITEMS);
    const seen = new Set<string>();
    const items: GroupItem[] = [];

    for (const raw of list) {
        if (!raw || typeof raw !== "object") continue;
        const record = raw as Record<string, unknown>;
        const prompt = sanitizeRichHtml(
            asText(record.prompt ?? record.question ?? record.word ?? record.item).replace(
                /^(?:[-–—•*]|\d+[.)]|[ক-৯]+[.)])\s*/u,
                "",
            ),
        );
        if (!stripHtml(prompt)) continue;
        const key = normalizeForCompare(prompt);
        if (!key || seen.has(key)) continue;
        seen.add(key);

        const answer = sanitizeRichHtml(
            asText(record.answer ?? record.meaning ?? record.right ?? record.value),
        );
        const item: GroupItem = { prompt };
        if (answer) item.answer = answer;
        const chapterId = chapters
            ? resolveChapterRef(
                  chapters,
                  asText(record.chapter ?? record.chapterNumber ?? record.chapterTitle) ||
                      null,
              )
            : null;
        if (chapterId) item.chapterId = chapterId;

        if (kind.shape === "mcq") {
            const options = Array.isArray(record.options)
                ? record.options
                      .map((option) => sanitizeRichHtml(asText(option)))
                      .filter((option) => stripHtml(option).length > 0)
                      .slice(0, 4)
                : [];
            const correctIndex =
                typeof record.correctIndex === "number" &&
                Number.isInteger(record.correctIndex) &&
                record.correctIndex >= 0 &&
                record.correctIndex < options.length
                    ? record.correctIndex
                    : keepUnmarked
                      ? null
                      : 0;
            if (options.length >= 2) {
                item.options = options;
                if (correctIndex !== null) item.correctIndex = correctIndex;
            }
        }

        items.push(item);
        if (items.length >= cap) break;
    }

    return items;
}
