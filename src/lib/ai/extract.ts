import { buildFingerprint } from "@/lib/question-fingerprint";
import {
    formatVerticalMathPrompt,
    normalizeWritingGrid,
    type GroupItem,
    type GroupKindDef,
    type VerticalMath,
    type VerticalMathOperator,
} from "@/lib/group-kinds";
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
    normalizeTableRow,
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
    type StimulusMcqItem,
    type TableCell,
    type TableCompletion,
} from "@/lib/questions";
import { sentenceOrderFromStory } from "@/lib/paper-groups";
import {
    callProvider,
    describeTransportError,
    loadAiConfig,
    readJson,
    type ProviderAttachment,
} from "@/lib/ai/provider";
import {
    IMAGE_CAPTURE_PROMPT,
    imageCaptureModel,
    readDraftImages,
    type DraftImage,
} from "@/lib/ai/image-capture";

export { loadAiConfig };

/** One question type offered for the paper being scanned. */
export type ExtractionTypeHint = {
    key: string;
    label: string;
    labelBn: string;
    instruction: string;
    instructionBn: string;
    shape: string;
};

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
    /** The class and subject the scan was told to read the paper for. */
    classId?: string;
    classSubjectId?: string;
    className?: string;
    subjectName?: string;
    /** The registry types the model may detect on this paper's questions. */
    types?: ExtractionTypeHint[];
    /** The subject's chapters, in order, so a question can name its own. */
    chapters?: ChapterLike[];
};

/** Class, subject and type catalog handed to the extraction prompt. */
export type ExtractionContext = {
    className?: string | null;
    subjectName?: string | null;
    types?: ExtractionTypeHint[];
    chapters?: ChapterLike[];
};

export type ExtractionPage = {
    index: number;
    fileName: string;
    mimeType: string;
    /** Whether diagram cropping/enhancement is enabled for this specific page. */
    captureImages?: boolean;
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

/**
 * A stable key for the same question read twice. The stored fingerprint is the
 * bank's own duplicate check; a draft that failed validation falls back to its
 * preview text, and an empty preview is never deduplicated.
 */
export function scanQuestionKey(question: ExtractedQuestion): string {
    if (question.fingerprint) {
        return `${question.draft.type}:${question.fingerprint}`;
    }
    const preview = normalizeForCompare(question.preview);
    return preview ? `${question.draft.type}:${preview}` : "";
}

/**
 * Drops questions already stored for another page of this scan, or repeated
 * earlier on this page, and renumbers the ids of what is kept.
 */
export function filterDuplicateQuestions(
    questions: ExtractedQuestion[],
    seen: Set<string>,
    idPrefix: string,
): ExtractedQuestion[] {
    const kept: ExtractedQuestion[] = [];
    for (const question of questions) {
        const key = scanQuestionKey(question);
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        kept.push(question);
    }
    return kept.map((question, index) => ({
        ...question,
        id: `${idPrefix}${index + 1}`,
    }));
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
    questionTypeKey?: string | null;
    options?: string[];
    correctIndex?: number;
    statements?: string[];
    statementPrompt?: string;
    stimulusMcqs?: StimulusMcqItem[];
    /** The structured layout a type prints; sent only when the card edits it. */
    passage?: string;
    gapAnswers?: string[];
    matchingColumns?: MatchingColumns;
    tableCompletion?: TableCompletion;
    sentenceOrder?: SentenceOrder;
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
    questionTypeKey?: string | null;
    options?: string[];
    correctIndex?: number;
    statements?: string[];
    statementPrompt?: string;
    stimulusMcqs?: StimulusMcqItem[];
    passage?: string;
    gapAnswers?: string[];
    matchingColumns?: MatchingColumns;
    tableCompletion?: TableCompletion;
    sentenceOrder?: SentenceOrder;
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

    const questionTypeKey =
        edit.questionTypeKey === undefined
            ? undefined
            : typeof edit.questionTypeKey === "string" &&
                edit.questionTypeKey.trim()
              ? edit.questionTypeKey.trim().toLowerCase().slice(0, 80)
              : null;

    const normalized = {
        stem: sanitizeRichHtml(edit.stem ?? ""),
        parts,
        marks:
            typeof edit.marks === "number" &&
            Number.isFinite(edit.marks) &&
            edit.marks > 0
                ? Math.min(edit.marks, 100)
                : null,
        ...(questionTypeKey !== undefined ? { questionTypeKey } : {}),
        ...normalizeEditLayout(edit),
    };

    if (Array.isArray(edit.stimulusMcqs)) {
        const cleaned = coerceStimulusMcqs(edit.stimulusMcqs);
        return {
            ...normalized,
            options: [],
            correctIndex: -1,
            stimulusMcqs: cleaned,
            marks: normalized.marks ?? Math.max(1, cleaned.length),
        };
    }

    // MCQ options are only sent by the generation editor; extraction leaves them out.
    if (Array.isArray(edit.options)) {
        const cleanedStatements = Array.isArray(edit.statements)
            ? edit.statements
                  .slice(0, 6)
                  .map((s) => sanitizeRichHtml(asText(s)))
                  .filter((s) => stripHtml(s).length > 0)
            : undefined;
        const cleanedStatementPrompt =
            typeof edit.statementPrompt === "string"
                ? edit.statementPrompt.trim().slice(0, 200)
                : undefined;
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
            ...(cleanedStatements !== undefined
                ? { statements: cleanedStatements }
                : {}),
            ...(cleanedStatementPrompt !== undefined
                ? { statementPrompt: cleanedStatementPrompt }
                : {}),
        };
    }

    return normalized;
}

/** Sanitizes the structured layout fields a reviewer edited on a card. */
function normalizeEditLayout(edit: ExtractionQuestionEdit): {
    passage?: string;
    gapAnswers?: string[];
    matchingColumns?: MatchingColumns;
    tableCompletion?: TableCompletion;
    sentenceOrder?: SentenceOrder;
} {
    const layout: ReturnType<typeof normalizeEditLayout> = {};
    if (edit.passage !== undefined) {
        layout.passage = sanitizeRichHtml(edit.passage);
    }
    if (Array.isArray(edit.gapAnswers)) {
        const answers = edit.gapAnswers
            .slice(0, MAX_GAP_ANSWERS)
            .map((answer) => sanitizeRichHtml(asText(answer)));
        while (answers.length > 0 && !stripHtml(answers[answers.length - 1])) {
            answers.pop();
        }
        layout.gapAnswers = answers;
    }
    // A layout the reviewer broke stays as it was rather than disappearing.
    const matchingColumns = edit.matchingColumns
        ? coerceMatchingColumns(edit.matchingColumns)
        : undefined;
    if (matchingColumns) layout.matchingColumns = matchingColumns;
    const tableCompletion = edit.tableCompletion
        ? coerceTableCompletion(edit.tableCompletion)
        : undefined;
    if (tableCompletion) layout.tableCompletion = tableCompletion;
    const sentenceOrder = edit.sentenceOrder
        ? normalizeSentenceOrderEdit(edit.sentenceOrder)
        : undefined;
    if (sentenceOrder) layout.sentenceOrder = sentenceOrder;
    return layout;
}

/**
 * Keeps a reviewer's sentence list in its printed order. The answer positions
 * stay as stored while the list length holds; a resized list renumbers 1…n.
 */
function normalizeSentenceOrderEdit(
    raw: SentenceOrder,
): SentenceOrder | undefined {
    const sentences = (Array.isArray(raw.sentences) ? raw.sentences : [])
        .slice(0, SENTENCE_ORDER_MAX)
        .map((sentence) => sanitizeRichHtml(asText(sentence)).trim());
    if (sentences.length < SENTENCE_ORDER_MIN) return undefined;
    const positions = Array.isArray(raw.positions) ? raw.positions : [];
    const usable =
        positions.length === sentences.length &&
        positions.every(
            (position) =>
                Number.isInteger(position) &&
                position >= 1 &&
                position <= sentences.length,
        ) &&
        new Set(positions).size === sentences.length;
    return {
        sentences,
        positions: usable
            ? positions.map((position) => Number(position))
            : sentences.map((_, index) => index + 1),
    };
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

const BASE_PROMPT = `You are reading a scanned question paper or a photographed page for a Bangladeshi school question bank. Extract every question you can see, exactly as written. Never translate, correct or rephrase.

Return one JSON object and nothing else:
{"questions":[{"type":"MCQ"|"CQ","questionTypeKey":null,"chapter":null,"language":"BN"|"EN"|"MIXED","stem":"...","passage":"","gapAnswers":[],"statements":[],"statementPrompt":"","options":["...","...","...","..."],"correctIndex":0,"stimulusMcqs":[{"stem":"...","statements":[],"statementPrompt":"","options":["...","...","...","..."],"correctIndex":0,"explanation":""}],"explanation":"","tableCompletion":{"caption":"","columns":[],"topRows":[],"rows":[]},"matchingColumns":{"rows":[]},"sentenceOrder":{"sentences":[]},"parts":[{"key":"a","text":"...","marks":1,"answer":"","options":[],"correctIndex":-1}],"marks":1}]}

Rules:
- MCQ questions have exactly four options. If the paper marks the answer (tick, bold, underline, or an answer key), set correctIndex to 0, 1, 2 or 3. If no answer is marked, set correctIndex to -1. Never guess the answer.
- CQ (creative or short-answer) questions have a stem (the passage or question) and as many parts as the paper has, labelled a, b, c and so on, each with its own text and marks. Use the marks printed beside each part; if none is printed, use 1.
- When several MCQs sit under one number and share one instruction (for example "Choose the correct answer" followed by a, b, c with four options each), return ONE "type":"MCQ" question per lettered item: its stem is that item's own sentence with the printed letter dropped, its four options are that item's options, and correctIndex is 0-3 (or -1 when no answer is marked). Never merge the items into one CQ. Drop the printed option markers ("(i)", "(ii)", "(iii)", "(iv)", "i)", "ii.") and keep only each option's own text. A written part leaves "options" empty and may use "answer".
- A CQ with no lettered parts at all (a single instruction or project item with its own marks) has an empty "parts" array and puts its total marks in "marks".
- Bangla stays in Bangla and English stays in English. Do not transliterate.
- Keep references to pictures in the text ("Figure 1", "চিত্র-১"). Do not describe the picture.
- Never copy the printed instruction into "stem" or a part's "text". The instruction belongs to the question type; the question itself starts after it.
- When one numbered question carries lettered items (a), (b), (c) … that are each a complete sentence or a stand-alone task, do not merge them: return ONE question per lettered item, each holding only that item's own wording with the printed letter dropped, and leave the shared instruction out of every one. Wording printed inside an item — a direction in parentheses and its trailing blank and question mark — belongs to that item and stays. A paragraph whose lettered blanks sit inside one continuous text, and a passage followed by lettered sub-questions, stay one question.
- Skip page headers, school names, margin marks, time instructions and section headings.
- Do not invent, complete or rephrase anything. If a question is cut off at the edge of the image, extract what is visible.
- Use plain text; subscripts and superscripts may be written as <sub>...</sub> and <sup>...</sup>.
- When a question stem or part contains a data table (such as a statistics frequency distribution table, class-interval table, or number grid in Math or Science), preserve it as clean HTML <table><thead><tr><th>...</th></tr></thead><tbody><tr><td>...</td></tr></tbody></table> (or <tbody><tr><td>...</td></tr></tbody> when there is no header row) inside "stem" or the part's "text". Never flatten table rows into plain text, and never use "tableCompletion" for data tables without numbered/lettered blanks.
- For mathematical expressions (fractions, powers/exponents, roots, Greek letters like π, geometry symbols like △ and ∠, and operators), wrap them in inline LaTeX delimiters $...$ — for example $\\frac{3}{8}$, $\\frac{x-y}{xy} + \\frac{y-z}{yz}$, $p^2 - \\sqrt{5}p + 1 = A$, $p^3 - \\frac{1}{p^3} = 4$, $\\sqrt{2}$, $\\sqrt[3]{8}$, $\\pi$, $\\triangle ABC$, $\\angle ABC = 90^\\circ$. Keep Bangla or English digits and wording exact.
- Output strictly valid RFC 8259 JSON: double-escape every backslash inside JSON strings (e.g. write "\\\\frac", "\\\\sqrt", "\\\\theta", "\\\\times") and escape any internal double quotes as \\".
- Leave out every field that does not apply.
- If the file contains no questions, return {"questions":[]}.`;

/** The layout instructions the model needs to fill the structured fields. */
const LAYOUT_RULES = `Detecting the question type and layout:
- Every question is printed under an instruction, usually in bold or italics just before it (for example "Fill in the blanks with the words from the box", "Complete the passage using suitable connectors", "Read the passage and complete the table"). Read that instruction, then look at how the item is laid out. The instruction tells you the type; it is never part of the question text.
- Set "questionTypeKey" to the key listed for this subject whose printed instruction and layout match. Use the exact lower-case key. Set it to null when nothing in the list fits.
- A type whose layout is "mcq" is returned with "type":"MCQ"; every other layout is "type":"CQ". Each lettered MCQ under one instruction is its own "type":"MCQ" question, with the printed letter and the printable option markers ("(i)", "(ii)", "(iii)", "(iv)") left out; never group them as parts of one CQ.
- Standalone multi-statement MCQ (a single numbered MCQ with Roman-numeral statements i., ii., iii. and a prompt like "নিচের কোনটি সঠিক?" / "Which of the following is correct?", WITHOUT a shared stimulus instruction answering multiple question numbers): this is a NORMAL MCQ (use the normal "bohunirbachoni" / "mcq" key, NEVER "mcq_stimulus"). Put the question stem in "stem", put each Roman-numeral statement (without "i.", "ii.", "iii.") in top-level "statements", put "নিচের কোনটি সঠিক?" in top-level "statementPrompt", and put the 4 options in "options". Leave "stimulusMcqs" empty.
- Stimulus-based MCQ group: ONLY use "questionTypeKey":"mcq_stimulus" and "stimulusMcqs" when the paper explicitly has a shared stimulus/passage/scenario with an instruction like "নিচের অংশটুকু পড়ো এবং ৭ ও ৮ নং প্রশ্নের উত্তর দাও", "নিচের দৃশ্যপটটি পড়ো এবং ৭ ও ৮ নং প্রশ্নের উত্তর দাও", or "Read the following passage/stem and answer questions 7 and 8" followed by 2 or more numbered MCQs. Check the question numbers named in the instruction (e.g. "৭ ও ৮ নং" means BOTH #7 and #8; "৭, ৮ ও ৯ নং" means #7, #8 and #9) — even when the 2nd or 3rd sub-question wraps to the top of the next column AND/OR has Roman-numeral statements (i., ii., iii.), it MUST be placed inside that same stimulus question's "stimulusMcqs" array and NEVER emitted as a separate standalone MCQ. Put ONLY the stimulus/passage text in "stem" — NEVER include the instruction sentence and NEVER include the first numbered sub-question (e.g. "৭. ...") inside "stem". Put each numbered sub-MCQ under that stimulus in "stimulusMcqs" in order (without its printed question number). If a sub-MCQ has Roman-numeral statements (i., ii., iii.) followed by a prompt like "নিচের কোনটি সঠিক?", put the statement lines (without "i.", "ii.", "iii.") in that sub-MCQ's "statements" and that prompt in its "statementPrompt". Drop printed option markers (ক, খ, গ, ঘ or A, B, C, D) from "options". Set "marks" to the number of sub-MCQs.
- Lettered short questions under one instruction ("Answer the following questions", "সংক্ষিপ্ত-উত্তর প্রশ্ন", "যে কোনো দশটি প্রশ্নের উত্তর দাও" with (a), (b), (c) or ক, খ, গ …) are each a complete question too: return one question per letter, with only that letter's own question as the stem or part "a", "questionTypeKey" set to the short-written type when offered (never the multi-part creative/srijonshil type), and the shared instruction left out.
- Gap-fill paragraph: a paragraph with blanks marked (a) ______, (b) ______ and so on. Put the paragraph in "stem", with every gap kept as (a) ______, and start at its first real sentence: the instruction sentence above it is not part of the paragraph. If the paper prints a separate reference text above the paragraph, put it in "passage"; otherwise leave "passage" empty. Leave "parts" empty. When the paper supplies the answers (for example in an answer key on the same page), put one answer per gap in "gapAnswers" in (a), (b) … order; otherwise leave "gapAnswers" empty.
- Word box: the instruction says the words, or the right forms of the verbs, are given in a box. Put only the printed box words in "passage", separated by commas with no sentence around them. Put the text with its (a) ______ gaps in "stem", without the instruction sentence. Leave "parts" empty.
- Information transfer / table completion: a boxed passage followed by a ruled table, with some answer blanks. Put the passage in "passage" and set "stem" to "". Add "tableCompletion": {"caption":"…","columns":["…"],"topRows":[],"rows":[]}. "caption" is the person, place or topic printed above the table, without the instruction sentence; leave it empty when the table prints no caption. "columns" are the printed column headers in order, one string per printed column: count the header cells themselves, never the number of body cells or blanks. Rows printed above the header row (a "Known as" or "Lifespan" band, for example) go in "topRows"; rows printed below the header go in "rows". Each row is an array of that row's cells, left to right, and each cell is {"text":"the printed text","gap":false,"colSpan":1}. Set "colSpan" to the number of printed columns the cell covers — a label that runs across the whole width has "colSpan" equal to the column count — and make each row's spans add up to that count. Set "gap":true only where the paper prints a numbered blank or a ruled answer line, and keep any printed words around that blank inside the cell's "text", but never the paper's own gap number or letter ("1)", "(ii)") and never its dotted or ruled answer line ("………", "______"): the app prints that gap label itself. A genuinely empty cell is {"text":"","gap":false}: never invent a gap, a column or text that is not printed. Put the answers for the gaps in "gapAnswers", reading the table top to bottom ("topRows" first), then left to right.
- Matching or joining columns (Column A with Column B, or a sentence split across numbered parts): add "matchingColumns":{"rows":[[…],…]}. Each row holds one complete correct pairing in the printed order of the first column, and each row has one entry per printed column. A sentence split into parts goes in one row, its parts in the order they read, not the scrambled printed order. Leave "stem" and "parts" empty: the grid is the whole question, and the printed instruction is not copied into it.
- Jumbled story ("Put the following parts of the story in correct order"): add "sentenceOrder":{"sentences":["…"]} listing the sentences in the correct story order, never the scrambled printed order. Leave "stem" and "parts" empty.
- Written item with one prompt and no sub-questions (letter, application, paragraph, essay, summary, completing a story, dialogue): leave "stem" empty and put the printed prompt, exactly as written, in a single part "a" with the marks printed for the item. This is how those types print.
- Lettered complete items under one instruction ("Change the sentences according to directions", "Tag the following sentences", "Transform the following sentences as directed", "Rewrite the following sentences"): follow the rule above and return ONE question per lettered item, each using the written-item layout with only that item's own sentence in part "a", the printed letter dropped and the shared instruction left out. Never merge them into one question. Keep every direction printed inside the item itself, in parentheses or after the sentence, exactly as printed, for example "(Make a complex sentence)", "(Make it interrogative)", "(Change into passive voice)". A tag-question item keeps its printed blank and question mark ("…, ______?"); never drop that tail or replace it with a full stop.
- A creative question with lettered parts keeps each part's text in "parts" as usual.
- "questionTypeKey" never changes the wording: extract the text exactly as printed either way.`;

function typeCatalogPrompt(context: ExtractionContext | undefined) {
    const types = Array.isArray(context?.types) ? context.types : [];
    const chapters = Array.isArray(context?.chapters) ? context.chapters : [];
    const where = [context?.className, context?.subjectName]
        .filter((part) => typeof part === "string" && part.trim())
        .join(" · ");
    if (types.length === 0) return "";
    const lines = types.map((type) => {
        const instructions = [type.instruction, type.instructionBn]
            .map((text) => text?.trim())
            .filter((text): text is string => Boolean(text));
        const printed = Array.from(new Set(instructions))
            .map((text) => `"${text}"`)
            .join(" / ");
        return `- ${type.key} — ${type.label} — printed instruction: ${printed || "(none)"} — layout: ${type.shape}`;
    });
    const chapterLines = chapters.map(
        (chapter, index) =>
            `${index + 1}. ${chapter.title}${chapter.titleBn ? ` / ${chapter.titleBn}` : ""}`,
    );
    const chapterBlock =
        chapterLines.length > 0
            ? `

This subject's chapters, in order:
${chapterLines.join("\n")}

Set "chapter" on each question to the chapter number (or the printed chapter title) when the paper itself names a chapter for that question. Use null when the paper prints no chapter, and never guess from the topic.`
            : "";
    return `${where ? `The paper is for ${where}.` : "This paper is for one class and subject."} These are the question types printed on this subject's papers:
${lines.join("\n")}
${chapterBlock}

${LAYOUT_RULES}`;
}

export type ExtractionPageContext = {
    /** 1-based position of this page in the scanned paper. */
    pageNumber: number;
    pageCount: number;
    /** The next page's image is attached, so a question can be finished on it. */
    hasNextPage: boolean;
    /** The last question already read from the previous page, as plain text. */
    previousQuestion?: string;
};

/** Tells the model where the page sits in the paper and how to stitch across pages. */
export function buildPagePrompt(page: ExtractionPageContext): string {
    const total = Math.max(page.pageCount, page.pageNumber);
    const lines = [
        `This image is page ${page.pageNumber} of ${total} of one scanned question paper.`,
        `- Return only the questions that start on page ${page.pageNumber}. Never extract a question that begins on the next page.`,
    ];
    if (page.hasNextPage) {
        lines.push(
            `- The second image is the start of the next page. Use it only to finish a question that is visibly cut off at the bottom of this page and carries on at the top of the next image; return that question once, whole. Everything else on the second image belongs to the next page: never list a question, option, part, table or passage whose number or heading starts there, and never use the second image to decide what this page contains.`,
        );
    } else {
        lines.push("- Nothing follows this page in the scan.");
    }
    lines.push(
        `- If this page prints only a reading passage and no numbered question of its own, return one question for that passage: "type":"CQ", "questionTypeKey" set to the passage type offered for this paper (such as seen_passage or unseen_passage) when the list has one, "stem" set to the passage text, "parts":[], and "marks" as printed, or 1 when none is printed. Never return the next page's numbered questions from this page.`,
    );
    if (page.pageNumber > 1) {
        lines.push(
            "- If the top of this page continues something from the previous page — a passage that starts mid-sentence, table rows with no numbered heading above them, or options with no question — do not return that fragment as a question: it was already read from the previous page. Start from the first numbered question that begins here.",
        );
    }
    const previous = page.previousQuestion
        ?.replace(/\s+/g, " ")
        .replace(/"/g, "'")
        .trim()
        .slice(-400);
    if (previous) {
        lines.push(
            `- The previous page ended with this question, already read: "${previous}". Do not extract it again from this page.`,
        );
    }
    return `Reading a paper across pages:\n${lines.join("\n")}`;
}

/** The full extraction prompt, with a type catalog when the paper's class is known. */
export function buildExtractionPrompt(
    context?: ExtractionContext,
    page?: ExtractionPageContext,
) {
    const catalog = typeCatalogPrompt(context);
    return [catalog ? `${BASE_PROMPT}\n\n${catalog}` : BASE_PROMPT]
        .concat(page ? [buildPagePrompt(page)] : [])
        .join("\n\n");
}

export async function extractQuestions(
    request: ExtractionRequest,
    options: {
        captureImages?: boolean;
        context?: ExtractionContext;
        page?: ExtractionPageContext;
        /** The page after this one, attached only so a cut-off question can finish. */
        nextPage?: ProviderAttachment | null;
    } = {},
): Promise<ExtractionResult> {
    const loaded = await loadAiConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error };

    const { config } = loaded;
    const override = options.captureImages
        ? imageCaptureModel(config.provider)
        : null;
    const model = override ?? config.model;
    const prompt = buildExtractionPrompt(options.context, options.page);
    const withImages = options.captureImages
        ? `${prompt}\n\n${IMAGE_CAPTURE_PROMPT}${
              options.nextPage
                  ? "\n- The second image is the next page, given only so a cut-off question can finish. Take picture markers and boxes only from the first image, and only for pictures printed on it."
                  : ""
          }`
        : prompt;

    const retryNote =
        '\n\nCRITICAL: Return ONLY one valid RFC 8259 JSON object matching {"questions":[...]} with no prose or markdown fences. Inside JSON strings, double-escape every backslash (e.g. \\\\frac, \\\\sqrt, \\\\theta, \\\\times) and escape inner double quotes as \\".';

    const attempts: { model: string; prompt: string }[] = [
        { model, prompt: withImages },
        {
            // If a capture override model returned invalid JSON or empty output,
            // fall back to the configured model on retry.
            model: override && override !== config.model ? config.model : model,
            prompt: `${withImages}${retryNote}`,
        },
    ];

    let lastError =
        "The AI reply was not valid JSON. Try the file again, or use CSV import.";
    let lastModel = model;

    for (let attemptIndex = 0; attemptIndex < attempts.length; attemptIndex += 1) {
        const attempt = attempts[attemptIndex];
        lastModel = attempt.model;

        let text: string;
        let tokensUsed: number | null;
        try {
            const call = await callProvider(config, {
                prompt: attempt.prompt,
                attachment: request,
                ...(options.nextPage
                    ? { attachments: [request, options.nextPage] }
                    : {}),
                ...(attempt.model !== config.model
                    ? { model: attempt.model }
                    : {}),
            });
            if (!call.ok) {
                lastError = call.error;
                const retryableEmpty =
                    attemptIndex === 0 && /empty reply/i.test(call.error);
                if (retryableEmpty) continue;
                return {
                    ok: false,
                    error: call.error,
                    provider: config.provider,
                    model: attempt.model,
                };
            }
            text = call.text;
            tokensUsed = call.tokensUsed;
        } catch (error) {
            return {
                ok: false,
                error: describeTransportError(error),
                provider: config.provider,
                model: attempt.model,
            };
        }

        const drafts = readDrafts(text, "BN", options.context?.types);
        if (drafts) {
            return {
                ok: true,
                drafts,
                provider: config.provider,
                model: attempt.model,
                tokensUsed,
            };
        }

        lastError =
            "The AI reply was not valid JSON. Try the file again, or use CSV import.";
    }

    return {
        ok: false,
        error: lastError,
        provider: config.provider,
        model: lastModel,
    };
}

/* ------------------------------------------------------------------ */
/* Reply parsing                                                       */
/* ------------------------------------------------------------------ */

type VisibleWord = { text: string; end: number };

/** Words of an HTML string with the index just past each one, tags skipped. */
function visibleWords(html: string) {
    const words: VisibleWord[] = [];
    let current = "";
    let end = 0;
    let index = 0;
    while (index < html.length) {
        const char = html[index];
        if (char === "<") {
            const close = html.indexOf(">", index);
            index = close === -1 ? html.length : close + 1;
            continue;
        }
        if (/\s/.test(char)) {
            if (current) {
                words.push({ text: current, end });
                current = "";
            }
            index += 1;
            continue;
        }
        current += char;
        index += 1;
        end = index;
    }
    if (current) words.push({ text: current, end });
    return words;
}

function comparableWord(word: string) {
    return word
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[\p{P}\p{S}]+/gu, "");
}

const SEPARATOR = /[\s.,:;!?…\-–—"'”“‘’()[\]{}]/;
const INLINE_TAG =
    /^<\/?(?:p|div|br|li|ul|ol|span|b|strong|i|em|u|sub|sup|blockquote)\b/;

/**
 * Drops a printed instruction that a model copied in front of the question.
 * Only an exact word-for-word match is removed, and only when a real question
 * is left behind, so text that merely starts with similar words is kept.
 */
function stripLeadingInstruction(text: string, instructions: string[]) {
    if (!text) return text;
    const words = visibleWords(text);
    if (words.length === 0) return text;

    for (const instruction of instructions) {
        const target = visibleWords(stripHtml(instruction))
            .map((word) => comparableWord(word.text))
            .filter(Boolean);
        if (target.length < 2) continue;
        if (target.join(" ").length < 12) continue;
        if (words.length <= target.length) continue;

        const matches = target.every(
            (word, position) => comparableWord(words[position].text) === word,
        );
        if (!matches) continue;

        let start = words[target.length - 1].end;
        while (start < text.length) {
            if (SEPARATOR.test(text[start])) {
                start += 1;
                continue;
            }
            if (text[start] === "<") {
                const close = text.indexOf(">", start);
                if (close === -1) break;
                if (
                    INLINE_TAG.test(text.slice(start, close + 1).toLowerCase())
                ) {
                    start = close + 1;
                    continue;
                }
            }
            break;
        }

        const rest = text.slice(start);
        if (normalizeForCompare(rest).length < 4) continue;
        return rest.trim();
    }

    return text;
}

/** Removes the type's printed instruction from the stem and every part. */
function stripDraftInstructions(draft: RawDraft, types: ExtractionTypeHint[]) {
    if (!draft.questionTypeKey) return draft;
    const hint = types.find((type) => type.key === draft.questionTypeKey);
    if (!hint) return draft;
    const instructions = [hint.instruction, hint.instructionBn].filter(
        (text): text is string => Boolean(text?.trim()),
    );
    if (instructions.length === 0) return draft;

    return {
        ...draft,
        stem: stripLeadingInstruction(draft.stem, instructions),
        parts: draft.parts.map((part) => ({
            ...part,
            text: stripLeadingInstruction(part.text, instructions),
        })),
    };
}

export function readDrafts(
    text: string,
    fallbackLanguage: QuestionLanguageValue = "BN",
    types?: ExtractionTypeHint[],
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

    const hints = Array.isArray(types) ? types : [];
    const processed = list
        .map((raw) => coerceDraft(raw, fallbackLanguage))
        .filter((draft): draft is RawDraft => draft !== null)
        .map((draft) =>
            hints.length > 0 ? stripDraftInstructions(draft, hints) : draft,
        )
        .map((draft) => restoreTagBlank(draft))
        .flatMap((draft) => splitMcqItems(draft, hints))
        .flatMap((draft) => splitTopicItems(draft, hints));
    return mergeSplitStimulusMcqs(processed).slice(0, 200);
}

/**
 * On 2-column papers, the 2nd sub-MCQ of a stimulus group (e.g. Q8 at the top of
 * column 2) is sometimes emitted as a separate MCQ right after a 1-item stimulus.
 * Merge it back into the stimulus group so all sub-MCQs stay together.
 */
function mergeSplitStimulusMcqs(drafts: RawDraft[]): RawDraft[] {
    const out: RawDraft[] = [];
    for (let i = 0; i < drafts.length; i += 1) {
        const current = drafts[i];
        const next = drafts[i + 1];
        if (
            current.type === "MCQ" &&
            current.stimulusMcqs?.length === 1 &&
            next &&
            next.type === "MCQ" &&
            !(next.stimulusMcqs?.length) &&
            next.options.length >= 2
        ) {
            const mergedSubs: StimulusMcqItem[] = [
                ...current.stimulusMcqs,
                {
                    stem: next.stem,
                    ...(next.statements?.length ? { statements: next.statements } : {}),
                    ...(next.statementPrompt ? { statementPrompt: next.statementPrompt } : {}),
                    options: next.options,
                    correctIndex: next.correctIndex,
                    ...(next.explanation ? { explanation: next.explanation } : {}),
                },
            ];
            out.push({
                ...current,
                stimulusMcqs: mergedSubs,
                marks: mergedSubs.length,
            });
            i += 1;
            continue;
        }
        out.push(current);
    }
    return out;
}

/**
 * The model sometimes returns lettered MCQs as one CQ with one MCQ part each.
 * Each part is a complete question of its own, so it becomes a plain MCQ; the
 * shared stem is the printed instruction and is dropped.
 */
function splitMcqItems(
    draft: RawDraft,
    types: ExtractionTypeHint[],
): RawDraft[] {
    if (draft.type !== "CQ" || draft.parts.length < 2) return [draft];
    if (!draft.questionTypeKey) return [draft];
    const hint = types.find((type) => type.key === draft.questionTypeKey);
    if (!hint || hint.shape.toLowerCase() !== "mcq") return [draft];
    if (draft.parts.some((part) => part.kind !== "mcq")) return [draft];

    return draft.parts.map((part) => ({
        ...draft,
        type: "MCQ" as const,
        stem: part.text,
        options: part.options,
        correctIndex: part.correctIndex,
        parts: [],
        marks: part.marks || draft.marks,
    }));
}

/**
 * A printed tag question ends with a blank and a question mark ("…, ______?").
 * The model often drops that tail and leaves a plain statement, so it is put
 * back; a tag item without its blank is not a tag question.
 */
function restoreTagBlank(draft: RawDraft): RawDraft {
    if (!draft.questionTypeKey || !/tag/i.test(draft.questionTypeKey)) {
        return draft;
    }

    const restore = (text: string) => {
        const plain = stripHtml(text);
        if (!plain.trim() || plain.includes("?") || /_{2,}/.test(plain)) {
            return text;
        }
        return `${text.replace(/\.\s*$/, "")}, ______?`;
    };

    if (draft.parts.length > 0) {
        return {
            ...draft,
            parts: draft.parts.map((part) =>
                part.kind === "text"
                    ? { ...part, text: restore(part.text) }
                    : part,
            ),
        };
    }

    return { ...draft, stem: restore(draft.stem) };
}

/** Layouts that print one numbered item per lettered sentence or question. */
const SPLIT_ITEM_SHAPES = new Set(["topic", "pair"]);

/**
 * A topic or pair type prints one numbered item per lettered sentence
 * ("Transform the following sentences", "Answer the following questions").
 * Models sometimes merge them into one CQ with lettered parts anyway, so each
 * part becomes its own question; a shared stem there is the printed instruction
 * and is dropped.
 */
function splitTopicItems(
    draft: RawDraft,
    types: ExtractionTypeHint[],
): RawDraft[] {
    if (draft.type !== "CQ" || draft.parts.length < 2) return [draft];
    if (!draft.questionTypeKey) return [draft];
    const hint = types.find((type) => type.key === draft.questionTypeKey);
    if (!hint || !SPLIT_ITEM_SHAPES.has(hint.shape.toLowerCase())) {
        return [draft];
    }
    if (draft.parts.some((part) => part.kind !== "text")) return [draft];
    if (
        stripHtml(draft.stem).trim() &&
        draft.parts.some((part) => stripHtml(part.text).split(/\s+/).length < 3)
    ) {
        return [draft];
    }

    return draft.parts.map((part) => ({
        ...draft,
        stem: part.text,
        parts: [],
        marks: part.marks || draft.marks,
        options: [],
        correctIndex: 0,
    }));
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

/**
 * A blank cell: an object with an explicit gap flag, or a string of only
 * underscores/dashes. A genuinely empty cell is not a gap, so a printed table
 * with empty cells keeps them empty instead of inventing answer blanks.
 */
function asTableGap(value: unknown): boolean {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const record = value as Record<string, unknown>;
        return (
            record.gap === true ||
            record.blank === true ||
            record.empty === true
        );
    }
    const text = asText(value);
    if (!stripHtml(text)) return false;
    return /^[_—–\-\s.]+$/.test(stripHtml(text));
}

function asTableSpan(value: unknown): number | undefined {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return undefined;
    }
    const record = value as Record<string, unknown>;
    const span = Math.trunc(Number(record.colSpan ?? record.colspan));
    return Number.isFinite(span) && span > 1 ? span : undefined;
}

function asTableCell(value: unknown): TableCell {
    const span = asTableSpan(value);
    const gap = asTableGap(value);
    const object =
        value && typeof value === "object" && !Array.isArray(value)
            ? (value as Record<string, unknown>)
            : null;
    // A gap cell may still carry the printed words around its blank.
    const text = object
        ? sanitizeRichHtml(asText(object.text ?? object.value))
        : gap
          ? ""
          : sanitizeRichHtml(asText(value));
    const cell: TableCell = { text };
    if (gap) cell.gap = true;
    if (span) cell.colSpan = span;
    return cell;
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

    const readRows = (source: unknown) => {
        const rows: TableCell[][] = [];
        for (const rawRow of (Array.isArray(source) ? source : []).slice(
            0,
            TABLE_COMPLETION_MAX_ROWS,
        )) {
            const cells = Array.isArray(rawRow)
                ? rawRow
                : rawRow &&
                    typeof rawRow === "object" &&
                    Array.isArray((rawRow as { cells?: unknown }).cells)
                  ? (rawRow as { cells: unknown[] }).cells
                  : [];
            if (cells.length === 0) continue;
            const row = normalizeTableRow(cells.map(asTableCell), width);
            if (row.every((cell) => !cell.gap && !stripHtml(cell.text)))
                continue;
            rows.push(row);
        }
        return rows;
    };

    const topRows = readRows(record.topRows);
    const rows = readRows(record.rows);
    if (rows.length === 0 && topRows.length === 0) return undefined;
    if (
        !topRows.some((row) => row.some((cell) => cell.gap)) &&
        !rows.some((row) => row.some((cell) => cell.gap))
    )
        return undefined;

    const caption = stripHtml(sanitizeRichHtml(asText(record.caption))).slice(
        0,
        200,
    );
    return {
        columns,
        rows,
        ...(topRows.length > 0 ? { topRows } : {}),
        ...(caption ? { caption } : {}),
    };
}

/**
 * Reads the `matchingColumns` object a model returns: `{ rows }` where each row
 * holds one part per column. Returns undefined unless some row has every part,
 * so a malformed grid falls back to the draft's text.
 */
function coerceMatchingColumns(raw: unknown): MatchingColumns | undefined {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const rawRows = Array.isArray((raw as { rows?: unknown }).rows)
        ? (raw as { rows: unknown[] }).rows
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
                row.length >= width && row.every((cell) => stripHtml(cell)),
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
        : raw &&
            typeof raw === "object" &&
            Array.isArray((raw as { sentences?: unknown }).sentences)
          ? (raw as { sentences: unknown[] }).sentences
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

/**
 * Strips a duplicated first sub-question (and its printed question number like "৭.")
 * if the model accidentally appended it to the end of the stimulus stem.
 */
function stripTrailingSubQuestion(stimulusStem: string, firstSubStem: string): string {
    const cleanSub = stripHtml(firstSubStem).trim();
    if (!cleanSub || cleanSub.length < 4) return stimulusStem;
    const idx = stimulusStem.lastIndexOf(cleanSub);
    if (idx <= 0) return stimulusStem;
    const before = stimulusStem
        .slice(0, idx)
        .replace(/(?:<br\s*\/?>|\s)*[০-৯0-9]+[.)।:]?\s*$/u, "")
        .trim();
    return before || stimulusStem;
}

function coerceStimulusMcqs(raw: unknown): StimulusMcqItem[] {
    if (!Array.isArray(raw)) return [];
    const items: StimulusMcqItem[] = [];
    for (const entry of raw) {
        if (!entry || typeof entry !== "object") continue;
        const record = entry as Record<string, unknown>;
        const stem = sanitizeRichHtml(asText(record.stem ?? record.question ?? record.text));
        if (!stripHtml(stem)) continue;
        const rawOptions = Array.isArray(record.options)
            ? record.options.map((opt) => sanitizeRichHtml(cleanOption(opt)))
            : [];
        const options = [0, 1, 2, 3].map((i) => rawOptions[i] ?? "");
        const statements = Array.isArray(record.statements)
            ? record.statements
                  .map((s) => sanitizeRichHtml(asText(s)))
                  .filter((s) => stripHtml(s).length > 0)
            : [];
        const statementPrompt = asText(record.statementPrompt);
        let correctIndex = -1;
        if (
            typeof record.correctIndex === "number" &&
            Number.isInteger(record.correctIndex) &&
            record.correctIndex >= 0 &&
            record.correctIndex <= 3
        ) {
            correctIndex = record.correctIndex;
        } else {
            const letter = asText(record.correct ?? record.answer).slice(0, 1).toUpperCase();
            const index = ["A", "B", "C", "D"].indexOf(letter);
            if (index >= 0) correctIndex = index;
        }
        items.push({
            stem,
            ...(statements.length > 0 ? { statements } : {}),
            ...(statementPrompt ? { statementPrompt } : {}),
            options,
            correctIndex,
            explanation: sanitizeRichHtml(asText(record.explanation)),
        });
    }
    return items;
}

/** Drops the printed option marker ("(i)", "ii)", "iv.") the paper adds. */
function cleanOption(value: unknown) {
    let option = asText(value);
    let previous: string;
    do {
        previous = option;
        option = option
            .replace(/^\s*\(?(?:[ivx]{1,4}|\d{1,2}|[a-h])\)?[.)]\s*/i, "")
            .trim();
    } while (option !== previous);
    return option;
}

function coerceDraft(
    raw: unknown,
    fallbackLanguage: QuestionLanguageValue = "BN",
): RawDraft | null {
    if (!raw || typeof raw !== "object") return null;
    const record = raw as Record<string, unknown>;

    const stem = asText(record.stem ?? record.question ?? record.text);
    // The model may name the registry type it recognised; the commit step
    // checks the key against the class+subject catalog before storing it.
    const questionTypeKey =
        asText(record.questionTypeKey ?? record.question_type_key)
            .trim()
            .toLowerCase()
            .replace(/[\s-]+/g, "_")
            .slice(0, 80) || null;

    const chapterRef =
        asText(record.chapter ?? record.chapterNumber ?? record.chapterTitle) ||
        null;
    const images = readDraftImages(record.images);

    const rawOptions = Array.isArray(record.options)
        ? record.options.map(cleanOption)
        : [];
    const filledOptions = rawOptions.filter((option) => option.length > 0);

    const typeValue = asText(record.type).toUpperCase();
    const stimulusMcqs = coerceStimulusMcqs(record.stimulusMcqs);
    const type: QuestionTypeValue =
        stimulusMcqs.length > 0
            ? "MCQ"
            : typeValue === "CQ" || typeValue === "CREATIVE"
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

    if (type === "MCQ" && stimulusMcqs.length > 0) {
        const cleanedStem = stripTrailingSubQuestion(stem, stimulusMcqs[0]?.stem ?? "");
        return {
            type,
            language,
            difficulty: parseDifficulty(record.difficulty),
            stem: cleanedStem,
            options: [],
            correctIndex: -1,
            stimulusMcqs,
            explanation: "",
            parts: [],
            marks: rawMarks ?? stimulusMcqs.length,
            source: "",
            chapterRef,
            questionTypeKey: questionTypeKey ?? "mcq_stimulus",
            ...(images.length ? { images } : {}),
        };
    }

    if (type === "MCQ") {
        if (!stem) return null;
        const options = [0, 1, 2, 3].map((index) => rawOptions[index] ?? "");
        const statements = Array.isArray(record.statements)
            ? record.statements
                  .map((s) => sanitizeRichHtml(asText(s)))
                  .filter((s) => stripHtml(s).length > 0)
                  .slice(0, 6)
            : [];
        const statementPrompt = asText(record.statementPrompt);
        // Never allow a single normal MCQ to keep questionTypeKey "mcq_stimulus".
        const safeQuestionTypeKey =
            questionTypeKey === "mcq_stimulus" ? null : questionTypeKey;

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
            ...(statements.length > 0 ? { statements } : {}),
            ...(statements.length > 0 && statementPrompt ? { statementPrompt } : {}),
            options,
            correctIndex,
            explanation: asText(record.explanation),
            parts: [],
            marks: rawMarks ?? 1,
            source: "",
            chapterRef,
            ...(safeQuestionTypeKey ? { questionTypeKey: safeQuestionTypeKey } : {}),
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
            ? entry.options.map(cleanOption)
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
        marks:
            rawMarks ?? (sentenceOrder ? sentenceOrder.sentences.length : null),
        source: "",
        chapterRef,
        ...(questionTypeKey ? { questionTypeKey } : {}),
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
        : value &&
            typeof value === "object" &&
            Array.isArray((value as { items?: unknown }).items)
          ? (value as { items: unknown[] }).items
          : [];
    if (list.length === 0) return [];

    const cap = Math.min(count, MAX_GROUP_ITEMS);
    const seen = new Set<string>();
    const items: GroupItem[] = [];

    for (const raw of list) {
        if (!raw || typeof raw !== "object") continue;
        const record = raw as Record<string, unknown>;
        let verticalMath: VerticalMath | undefined;
        if (record.verticalMath && typeof record.verticalMath === "object") {
            const vmRec = record.verticalMath as Record<string, unknown>;
            const nums = Array.isArray(vmRec.numbers)
                ? vmRec.numbers
                      .map((n) => asText(n).trim().slice(0, 32))
                      .filter(Boolean)
                      .slice(0, 5)
                : [];
            if (nums.length >= 2) {
                const rawOp = asText(vmRec.operator).trim();
                const operator: VerticalMathOperator =
                    rawOp === "-" || rawOp === "−"
                        ? "-"
                        : rawOp === "×" || rawOp === "*" || rawOp === "x"
                          ? "×"
                          : rawOp === "÷" || rawOp === "/"
                            ? "÷"
                            : "+";
                verticalMath = { numbers: nums, operator };
            }
        }
        const writingGrid = normalizeWritingGrid(record.writingGrid);
        const rawPrompt = sanitizeRichHtml(
            asText(
                record.prompt ?? record.question ?? record.word ?? record.item,
            ).replace(/^(?:[-–—•*]|\d+[.)]|[ক-৯]+[.)])\s*/u, ""),
        );
        const prompt =
            stripHtml(rawPrompt) || !verticalMath
                ? rawPrompt
                : formatVerticalMathPrompt(verticalMath);
        if (!stripHtml(prompt) && !verticalMath && !writingGrid) continue;
        const key = normalizeForCompare(
            prompt || (writingGrid?.headerText ?? `grid_${items.length}`),
        );
        if (!key || seen.has(key)) continue;
        seen.add(key);

        const answer = sanitizeRichHtml(
            asText(
                record.answer ?? record.meaning ?? record.right ?? record.value,
            ),
        );
        const item: GroupItem = { prompt };
        if (verticalMath) item.verticalMath = verticalMath;
        if (writingGrid) item.writingGrid = writingGrid;
        if (answer) item.answer = answer;
        const chapterId = chapters
            ? resolveChapterRef(
                  chapters,
                  asText(
                      record.chapter ??
                          record.chapterNumber ??
                          record.chapterTitle,
                  ) || null,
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
