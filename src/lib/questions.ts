import {
  formatVerticalMathPrompt,
  GROUP_KINDS,
  groupKindDef,
  isGroupLayout,
  isGroupShape,
  normalizeWritingGrid,
  PARTS_OF_SENTENCES_KEY,
  sectionInstruction,
  type GroupItem,
  type GroupPayload,
  type VerticalMath,
  type VerticalMathOperator,
} from "@/lib/group-kinds";

export type QuestionTypeValue = "MCQ" | "CQ";
export type QuestionLanguageValue = "BN" | "EN" | "MIXED";
export type QuestionDifficultyValue = "EASY" | "MEDIUM" | "HARD";

export const QUESTION_TYPES: { value: QuestionTypeValue; label: string }[] = [
  { value: "MCQ", label: "Multiple choice (MCQ)" },
  { value: "CQ", label: "Creative / CQ" },
];

export const QUESTION_LANGUAGES: {
  value: QuestionLanguageValue;
  label: string;
}[] = [
  { value: "BN", label: "Bangla" },
  { value: "EN", label: "English" },
  { value: "MIXED", label: "Mixed" },
];

export const QUESTION_DIFFICULTIES: {
  value: QuestionDifficultyValue;
  label: string;
}[] = [
  { value: "EASY", label: "Easy" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HARD", label: "Hard" },
];

export function questionDifficultyLabel(value: QuestionDifficultyValue | null | undefined) {
  return QUESTION_DIFFICULTIES.find((entry) => entry.value === value)?.label ?? null;
}

export const MCQ_OPTION_KEYS = ["A", "B", "C", "D"] as const;
export const CQ_PART_KEYS = ["a", "b", "c", "d"] as const;
export const CQ_PART_ALPHABET = "abcdefghijklmnopqrstuvwxyz";

/** Bengali letters for CQ parts: (ক), (খ), (গ) … */
export const CQ_PART_LABELS_BN = [
  "ক",
  "খ",
  "গ",
  "ঘ",
  "ঙ",
  "চ",
  "ছ",
  "জ",
  "ঝ",
  "ঞ",
  "ট",
  "ঠ",
  "ড",
  "ঢ",
  "ণ",
  "ত",
  "থ",
  "দ",
  "ধ",
  "ন",
  "প",
  "ফ",
  "ব",
  "ভ",
  "ম",
  "য",
  "র",
  "ল",
] as const;

export function cqPartKey(index: number) {
  return CQ_PART_ALPHABET[Math.min(Math.max(index, 0), CQ_PART_ALPHABET.length - 1)];
}

export function cqPartLabel(key: string, bengali: boolean) {
  if (!bengali) return key;
  const index = CQ_PART_ALPHABET.indexOf(key.toLowerCase());
  return CQ_PART_LABELS_BN[index] ?? key;
}

const ROMAN_PLACES: [number, string][] = [
  [1000, "m"],
  [900, "cm"],
  [500, "d"],
  [400, "cd"],
  [100, "c"],
  [90, "xc"],
  [50, "l"],
  [40, "xl"],
  [10, "x"],
  [9, "ix"],
  [5, "v"],
  [4, "iv"],
  [1, "i"],
];

/** The label for the option or gap at `index`: (i), (ii) … past any count. */
export function romanOptionKey(index: number) {
  let value = Math.max(Math.trunc(index), 0) + 1;
  let key = "";
  for (const [place, numeral] of ROMAN_PLACES) {
    while (value >= place) {
      key += numeral;
      value -= place;
    }
  }
  return key;
}

export const QUESTION_STATUS_META = {
  DRAFT: { label: "Draft", variant: "muted" },
  PUBLISHED: { label: "Published", variant: "success" },
  ARCHIVED: { label: "Archived", variant: "outline" },
} as const;

export type UploadedQuestionMedia = {
  id: string;
  url: string;
  mimeType: string;
  size: number;
};

export type MediaUploadResult =
  | { ok: true; media: UploadedQuestionMedia }
  | { ok: false; error: string };

export type StimulusMcqItem = {
  id?: string;
  stem: string;
  statements?: string[];
  statementPrompt?: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
};

export type McqPayload = {
  stem: string;
  /** Optional Roman-numeral child statements (i., ii., iii.) for multi-statement MCQs. */
  statements?: string[];
  /** Optional prompt below child statements (defaults to "নিচের কোনটি সঠিক?" / "Which of the following is correct?"). */
  statementPrompt?: string;
  options: string[];
  /** -1 when the paper printed no answer and the author has not marked one yet. */
  correctIndex: number;
  explanation?: string;
  /** When present, `stem` is a stimulus and these are the MCQs under it. */
  stimulusMcqs?: StimulusMcqItem[];
  /** Optional instruction template override (supports `{numbers}` placeholder). */
  instruction?: string;
};

export function isStimulusMcqPayload(
  payload: QuestionPayload | null | undefined,
): payload is McqPayload & { stimulusMcqs: StimulusMcqItem[] } {
  return (
    Boolean(payload) &&
    "options" in (payload as McqPayload) &&
    Array.isArray((payload as McqPayload).stimulusMcqs) &&
    ((payload as McqPayload).stimulusMcqs?.length ?? 0) > 0
  );
}

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
function toBnNum(n: number): string {
  return String(n).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function stimulusNumbersText(
  startNumber: number,
  count: number,
  bengali: boolean,
): string {
  const nums = Array.from({ length: Math.max(1, count) }, (_, i) => {
    const val = startNumber + i;
    return bengali ? toBnNum(val) : String(val);
  });
  if (nums.length === 1) return nums[0];
  const joiner = bengali ? " ও " : " & ";
  return `${nums.slice(0, -1).join(", ")}${joiner}${nums[nums.length - 1]}`;
}

export function formatStimulusInstruction(
  startNumber: number,
  count: number,
  bengali: boolean,
  customInstruction?: string | null,
): string {
  const numbers = stimulusNumbersText(startNumber, count, bengali);
  const custom = customInstruction?.trim();
  if (custom) {
    return custom.includes("{numbers}")
      ? custom.replace(/\{numbers\}/g, numbers)
      : custom;
  }
  if (bengali) {
    return `নিচের অংশটুকু পড়ো এবং ${numbers} নং প্রশ্নের উত্তর দাও:`;
  }
  return count === 1
    ? `Read the following passage and answer question ${numbers}:`
    : `Read the following passage and answer questions ${numbers}:`;
}

export function hasCorrectAnswer(payload: McqPayload) {
  return (
    Number.isInteger(payload.correctIndex) &&
    payload.correctIndex >= 0 &&
    payload.correctIndex < payload.options.length
  );
}

export type CqPart = {
  key: string;
  text: string;
  marks: number;
  answer?: string;
  options?: string[];
  correctIndex?: number;
};

export type QuestionDraftPart = {
  key: string;
  text: string;
  marks: number;
  answer: string;
  kind: "text" | "mcq";
  options: string[];
  correctIndex: number;
};

export type CqPayload = {
  stem: string;
  parts: CqPart[];
  /** Gap-fill questions print this reference text inside a box above the gaps. */
  passage?: string;
  /** One answer per gap in (a)–(e) order; the author may leave them out. */
  gapAnswers?: string[];
  /** Table-completion questions print this table below the boxed passage. */
  tableCompletion?: TableCompletion;
  /** Three-column matching questions print these rows as columns A, B and C. */
  matchingColumns?: MatchingColumns;
  /** Story-sentence questions print these sentences out of order. */
  sentenceOrder?: SentenceOrder;
};

/** One cell of a table-completion question; a gap cell takes an answer. */
export type TableCell = {
  text: string;
  gap?: boolean;
  /** How many printed columns this cell covers; absent means one. */
  colSpan?: number;
};

export type TableCompletion = {
  /** The passage's subject, used in the printed instruction ("Read the passage on …"). */
  caption?: string;
  columns: string[];
  /** Rows printed above the header, such as a paper's "Known as" band. */
  topRows?: TableCell[][];
  rows: TableCell[][];
};

/**
 * A columns matching question. Each row holds the true parts of one complete
 * sentence, one per column, in order. Renderers shuffle every column after the
 * first from the row text itself, so the printed paper and the PDF always agree
 * and the answer key is simply each row read in order.
 */
export type MatchingColumns = {
  rows: string[][];
};

/**
 * A story-sentence ordering question. `sentences` is the order the paper prints
 * them in; `positions[i]` is the 1-based place sentence i takes in the story.
 */
export type SentenceOrder = {
  sentences: string[];
  positions: number[];
};

export const SENTENCE_ORDER_MIN = 3;
export const SENTENCE_ORDER_MAX = 12;
export const SENTENCE_ORDER_DEFAULT = 8;

export const MATCHING_COLUMNS_MIN_COLUMNS = 2;
export const MATCHING_COLUMNS_MAX_COLUMNS = 6;
export const MATCHING_COLUMNS_DEFAULT_COLUMNS = 3;
export const MATCHING_COLUMNS_MAX_ROWS = 10;
export const MATCHING_COLUMNS_DEFAULT_ROWS = 5;

/** Clamps a requested width to the columns a matching grid can print. */
export function matchingGridWidth(rows: readonly (readonly string[])[]) {
  const widest = rows.reduce((max, row) => Math.max(max, row.length), 0);
  return Math.min(Math.max(widest, MATCHING_COLUMNS_MIN_COLUMNS), MATCHING_COLUMNS_MAX_COLUMNS);
}
export const TABLE_COMPLETION_MAX_COLUMNS = 8;
export const TABLE_COMPLETION_MAX_ROWS = 20;
/** Gap answers kept on any CQ payload; both layouts use the same field. */
export const MAX_GAP_ANSWERS = 10;

/**
 * Clamps every cell's span to the columns it has left and pads the row with
 * blank single cells, so a scanned or edited table always covers `width`
 * columns exactly and every renderer can walk it cell by cell.
 */
export function normalizeTableRow(
  row: readonly TableCell[] | undefined,
  width: number,
): TableCell[] {
  const cells: TableCell[] = [];
  let used = 0;
  for (const cell of row ?? []) {
    const remaining = width - used;
    if (remaining <= 0) break;
    const requested = Math.trunc(Number(cell?.colSpan ?? 1));
    const span = Math.min(Math.max(Number.isFinite(requested) ? requested : 1, 1), remaining);
    const normalized: TableCell = { text: cell?.text ?? "" };
    if (cell?.gap) normalized.gap = true;
    if (span > 1) normalized.colSpan = span;
    cells.push(normalized);
    used += span;
  }
  while (used < width) {
    cells.push({ text: "" });
    used += 1;
  }
  return cells;
}

/** Reads one stored or posted table cell, keeping its gap flag and span. */
export function tableCellFromUnknown(value: unknown): TableCell {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  const text =
    typeof record?.text === "string" ? record.text : typeof value === "string" ? value : "";
  const colSpan = Number(record?.colSpan);
  return {
    text,
    ...(record?.gap === true ? { gap: true } : {}),
    ...(Number.isFinite(colSpan) && colSpan > 1 ? { colSpan } : {}),
  };
}

/** Drops the unused slots the composer posts after the last gap's answer. */
function trimTrailingBlankAnswers(answers: string[]) {
  while (answers.length > 0 && !answers[answers.length - 1]) answers.pop();
  return answers;
}

export type QuestionPayload = McqPayload | CqPayload | GroupPayload;

export type QuestionDraft = {
  type: QuestionTypeValue;
  language: QuestionLanguageValue;
  /** Set by the generator; hand-written and imported questions leave it out. */
  difficulty?: QuestionDifficultyValue | null;
  stem: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  parts: QuestionDraftPart[];
  marks: number | null;
  source: string;
  /** The registry type the generator was told to write; absent on imports. */
  questionTypeKey?: string | null;
  /** Boxed reference text of a gap-fill question. */
  passage?: string;
  /** Gap-fill answers in (a)–(e) order; blank entries are allowed. */
  gapAnswers?: string[];
  /** The ruled table of a table-completion question. */
  tableCompletion?: TableCompletion;
  /** The A/B/C rows of a three-column matching question. */
  matchingColumns?: MatchingColumns;
  /** The out-of-order sentences of a story-ordering question. */
  sentenceOrder?: SentenceOrder;
  /** Stimulus-based MCQ sub-questions. */
  stimulusMcqs?: StimulusMcqItem[];
  /** Optional custom instruction for stimulus MCQ. */
  instruction?: string;
  /** Optional Roman-numeral child statements (i., ii., iii.) for normal MCQs. */
  statements?: string[];
  /** Optional prompt below child statements for normal MCQs. */
  statementPrompt?: string;
};

const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "strong",
  "em",
  "u",
  "ol",
  "ul",
  "li",
  "sup",
  "sub",
  "blockquote",
  "img",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
]);

const TAG_ALIASES: Record<string, string> = {
  b: "strong",
  i: "em",
  s: "u",
  strike: "u",
  del: "u",
  div: "p",
  h1: "p",
  h2: "p",
  h3: "p",
  h4: "p",
  h5: "p",
  h6: "p",
};

const VOID_TAGS = new Set(["br", "img"]);
const TAG_PATTERN = /^<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/;
const MAX_HTML_LENGTH = 20000;

const IMAGE_SRC = /^\/uploads\/questions\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|jpe?g|webp|gif)$/i;

export function escapeText(text: string) {
  return text
    .replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#x[0-9a-fA-F]{1,6});)/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function attribute(raw: string, name: string) {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(raw);
  return match ? (match[2] ?? match[3] ?? match[4] ?? "") : "";
}

/** Only our own uploaded question images, rebuilt from scratch with `src` and `alt`. */
function questionImage(raw: string) {
  const src = attribute(raw, "src");
  if (!IMAGE_SRC.test(src) || src.includes("..")) return "";
  const alt = escapeText(attribute(raw, "alt")).replace(/"/g, "&quot;").slice(0, 200);
  return `<img src="${src}" alt="${alt}">`;
}

function tableCellTag(raw: string, canonical: "th" | "td") {
  const colspanMatch = /\bcolspan\s*=\s*(?:"(\d{1,2})"|'(\d{1,2})'|(\d{1,2}))/i.exec(raw);
  const rowspanMatch = /\browspan\s*=\s*(?:"(\d{1,2})"|'(\d{1,2})'|(\d{1,2}))/i.exec(raw);
  const colspan = Number.parseInt(colspanMatch?.[1] ?? colspanMatch?.[2] ?? colspanMatch?.[3] ?? "", 10);
  const rowspan = Number.parseInt(rowspanMatch?.[1] ?? rowspanMatch?.[2] ?? rowspanMatch?.[3] ?? "", 10);
  const attrs: string[] = [];
  if (Number.isFinite(colspan) && colspan > 1 && colspan <= 20) {
    attrs.push(`colspan="${colspan}"`);
  }
  if (Number.isFinite(rowspan) && rowspan > 1 && rowspan <= 20) {
    attrs.push(`rowspan="${rowspan}"`);
  }
  return attrs.length > 0 ? `<${canonical} ${attrs.join(" ")}>` : `<${canonical}>`;
}

/**
 * Keeps a small, attribute-free subset of HTML. Anything else is removed as a
 * tag; its text stays as escaped text. No attributes survive (except safe
 * relative img src/alt and numeric table cell colspan/rowspan), so event
 * handlers and javascript: URLs cannot be stored.
 */
export function sanitizeHtml(input: string, allowedTags: Set<string>) {
  const source = input.slice(0, MAX_HTML_LENGTH * 2);
  let output = "";
  let index = 0;

  while (index < source.length) {
    const nextTag = source.indexOf("<", index);
    if (nextTag === -1) {
      output += escapeText(source.slice(index));
      break;
    }

    output += escapeText(source.slice(index, nextTag));
    const match = TAG_PATTERN.exec(source.slice(nextTag));

    if (!match) {
      output += "&lt;";
      index = nextTag + 1;
      continue;
    }

    const raw = match[0];
    const closing = raw.startsWith("</");
    const name = match[1].toLowerCase();
    const canonical = allowedTags.has(name) ? name : TAG_ALIASES[name];

    if (canonical) {
      if (canonical === "img") {
        if (!closing) output += questionImage(raw);
      } else if (VOID_TAGS.has(canonical)) {
        if (!closing) output += `<${canonical}>`;
      } else if (!closing && (canonical === "th" || canonical === "td")) {
        output += tableCellTag(raw, canonical);
      } else {
        output += closing ? `</${canonical}>` : `<${canonical}>`;
      }
    }

    index = nextTag + raw.length;
  }

  return output.slice(0, MAX_HTML_LENGTH);
}

export function sanitizeRichHtml(input: string) {
  return sanitizeHtml(input, ALLOWED_TAGS);
}

/** Two or more pictures in a row on the page were cut as separate files. */
const ADJACENT_IMAGES = /<img\b[^>]*>(?:(?:\s|<br\s*\/?>)*<img\b[^>]*>)+/gi;

/**
 * Puts pictures that sit next to each other into one row, so a question with
 * side-by-side diagrams reads as one picture instead of a stack. Runs of a
 * single picture are left alone.
 */
export function groupRichImages(html: string) {
  return html.replace(ADJACENT_IMAGES, (run) => {
    const images = run.match(/<img\b[^>]*>/gi) ?? [];
    return images.length > 1 ? `<span class="rich-img-row">${images.join(" ")}</span>` : run;
  });
}

const ENTITY_MAP: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
};

export function stripHtml(input: string) {
  return input
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|amp|lt|gt|quot|apos|#39);/g, (entity) => ENTITY_MAP[entity] ?? " ")
    .replace(/&#(\d{1,7});/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/\s+/g, " ")
    .trim();
}

export function hasVisibleHtml(input: string | null | undefined): boolean {
  if (!input) return false;
  return Boolean(stripHtml(input) || /<(?:img|table|svg|hr)\b/i.test(input));
}

export function normalizeForCompare(input: string) {
  return stripHtml(input)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function questionExcerpt(stem: string, length = 120) {
  const text = stripHtml(stem);
  if (text.length <= length) return text;
  let cut = text.slice(0, length - 1).trimEnd();
  // Avoid cutting in the middle of an inline `$...$` math expression.
  const dollarCount = (cut.match(/\$/g) ?? []).length;
  if (dollarCount % 2 === 1) {
    const lastDollar = cut.lastIndexOf("$");
    if (lastDollar > 12) {
      cut = cut.slice(0, lastDollar).trimEnd();
    }
  }
  return `${cut}…`;
}

export function isMcqPayload(payload: QuestionPayload): payload is McqPayload {
  return Array.isArray((payload as McqPayload).options);
}

export function isCqPayload(payload: QuestionPayload): payload is CqPayload {
  return Array.isArray((payload as CqPayload).parts);
}

export function isGroupPayload(payload: QuestionPayload): payload is GroupPayload {
  const candidate = payload as GroupPayload;
  return typeof candidate.groupKind === "string" && Array.isArray(candidate.items);
}

/** One-line summary for lists, where a GROUP question has no stem of its own. */
export function payloadExcerpt(payload: QuestionPayload, length = 120) {
  if (isGroupPayload(payload)) {
    const label =
      payload.labelBn?.trim() ||
      payload.label?.trim() ||
      groupKindDef(payload.groupKind)?.labelBn ||
      payload.groupKind;
    return questionExcerpt(`${label} — ${sectionInstruction(payload, true)}`, length);
  }
  const stem = questionExcerpt(payload.stem ?? "", length);
  if (stem) return stem;
  // Imported essays and letter prompts store the prompt in the first part.
  if (isCqPayload(payload)) {
    for (const part of payload.parts) {
      const text = questionExcerpt(part.text ?? "", length);
      if (text) return text;
    }
    const matching = payload.matchingColumns;
    if (matching?.rows.length) {
      const text = questionExcerpt(matching.rows[0].join(" "), length);
      if (text) return text;
    }
    const table = payload.tableCompletion;
    if (table) {
      const label =
        table.caption?.trim() ||
        table.columns
          .map((column) => column.trim())
          .filter(Boolean)
          .join(" · ");
      const text = questionExcerpt(label, length);
      if (text) return text;
    }
    const order = payload.sentenceOrder;
    if (order?.sentences.length) {
      const text = questionExcerpt(order.sentences[0], length);
      if (text) return text;
    }
    const passage = questionExcerpt(payload.passage ?? "", length);
    if (passage) return passage;
  }
  return "";
}

export const MAX_GROUP_ITEMS = 100;
/** A bank section may span several 100-item rows; the dialog edits them merged. */
export const MAX_SECTION_ITEMS = 500;

function parseGroupItems(value: unknown): GroupItem[] | null {
  if (!Array.isArray(value)) return null;
  const items: GroupItem[] = [];
  for (const raw of value.slice(0, MAX_GROUP_ITEMS)) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw as Record<string, unknown>;
    const prompt = typeof record.prompt === "string" ? sanitizeRichHtml(record.prompt) : "";
    const isAllowedImage = (v: unknown): v is string =>
      typeof v === "string" &&
      (v.trim().startsWith("data:image/") || v.trim().startsWith("/uploads/"));
    const imageUrl = isAllowedImage(record.imageUrl)
      ? record.imageUrl.trim()
      : undefined;
    const imageUrls = Array.isArray(record.imageUrls)
      ? record.imageUrls
          .filter(isAllowedImage)
          .map((u) => u.trim())
          .slice(0, 10)
      : [];
    const parseVerticalMath = (rawVm: unknown): VerticalMath | undefined => {
      if (!rawVm || typeof rawVm !== "object") return undefined;
      const vmRec = rawVm as Record<string, unknown>;
      const nums = Array.isArray(vmRec.numbers)
        ? vmRec.numbers
            .filter((n): n is string => typeof n === "string")
            .map((n) => n.trim().slice(0, 32))
            .filter(Boolean)
            .slice(0, 5)
        : [];
      if (nums.length < 2) return undefined;
      const rawOp = typeof vmRec.operator === "string" ? vmRec.operator.trim() : "+";
      const op: VerticalMathOperator =
        rawOp === "-" || rawOp === "−"
          ? "-"
          : rawOp === "×" || rawOp === "*" || rawOp === "x"
            ? "×"
            : rawOp === "÷" || rawOp === "/"
              ? "÷"
              : "+";
      return { numbers: nums, operator: op };
    };
    const verticalMath = parseVerticalMath(record.verticalMath);
    const writingGrid = normalizeWritingGrid(record.writingGrid);
    const effectivePrompt =
      stripHtml(prompt) || !verticalMath
        ? prompt
        : formatVerticalMathPrompt(verticalMath);
    if (
      !stripHtml(effectivePrompt) &&
      !imageUrl &&
      imageUrls.length === 0 &&
      !verticalMath &&
      !writingGrid
    ) {
      continue;
    }
    const item: GroupItem = { prompt: effectivePrompt };
    if (verticalMath) item.verticalMath = verticalMath;
    if (writingGrid) item.writingGrid = writingGrid;
    if (imageUrl) item.imageUrl = imageUrl;
    if (imageUrls.length > 0) item.imageUrls = imageUrls;
    if (typeof record.answer === "string" && record.answer.trim()) {
      item.answer = sanitizeRichHtml(record.answer);
    }
    if (typeof record.meta === "string" && record.meta.trim()) {
      item.meta = sanitizeRichHtml(record.meta);
    }
    if (typeof record.chapterId === "string") {
      const chapterId = record.chapterId.trim();
      if (chapterId && chapterId.length <= 64) item.chapterId = chapterId;
    }
    const options = Array.isArray(record.options)
      ? record.options
          .filter((option): option is string => typeof option === "string")
          .map((option) => sanitizeRichHtml(option))
      : [];
    if (options.length >= 2) {
      item.options = options;
      if (
        typeof record.correctIndex === "number" &&
        Number.isInteger(record.correctIndex) &&
        record.correctIndex >= 0 &&
        record.correctIndex < options.length
      ) {
        item.correctIndex = record.correctIndex;
      }
    }
    items.push(item);
  }
  return items.length ? items : null;
}

const GROUP_KIND_KEY = /^[a-z][a-z0-9_]{0,63}$/;

function optionalHtml(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" && value.trim() ? sanitizeRichHtml(value) : undefined;
}

function parseGroupPayload(record: Record<string, unknown>): GroupPayload | null {
  const groupKind = typeof record.groupKind === "string" ? record.groupKind : "";
  if (!GROUP_KIND_KEY.test(groupKind)) return null;
  const items = parseGroupItems(record.items);
  if (!items) return null;

  const builtin = GROUP_KINDS[groupKind];
  const perItemMarks =
    typeof record.perItemMarks === "number" &&
    Number.isFinite(record.perItemMarks) &&
    record.perItemMarks > 0
      ? Math.min(record.perItemMarks, 100)
      : (builtin?.perItemMarks ?? 1);

  const choose =
    typeof record.choose === "number" && Number.isInteger(record.choose) && record.choose >= 1
      ? Math.min(record.choose, items.length)
      : null;

  const instruction = optionalHtml(record, "instruction");
  const label = optionalHtml(record, "label");
  const labelBn = optionalHtml(record, "labelBn");
  const defaultInstruction = optionalHtml(record, "defaultInstruction");
  const defaultInstructionBn = optionalHtml(record, "defaultInstructionBn");
  const shape = isGroupShape(record.shape) ? record.shape : builtin?.shape;
  const layout = isGroupLayout(record.layout) ? record.layout : undefined;

  return {
    groupKind,
    items,
    perItemMarks,
    choose,
    ...(instruction ? { instruction } : {}),
    ...(shape ? { shape } : {}),
    ...(layout ? { layout } : {}),
    ...(label ? { label } : {}),
    ...(labelBn ? { labelBn } : {}),
    ...(defaultInstruction ? { defaultInstruction } : {}),
    ...(defaultInstructionBn ? { defaultInstructionBn } : {}),
  };
}

export function parseQuestionPayload(value: unknown): QuestionPayload | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const stem = typeof record.stem === "string" ? record.stem : "";

  if (typeof record.groupKind === "string" && Array.isArray(record.items)) {
    return parseGroupPayload(record);
  }

  if (Array.isArray(record.stimulusMcqs) && record.stimulusMcqs.length > 0) {
    const stimulusMcqs: StimulusMcqItem[] = [];
    for (const rawItem of record.stimulusMcqs) {
      if (!rawItem || typeof rawItem !== "object") continue;
      const itemRec = rawItem as Record<string, unknown>;
      const itemStem = typeof itemRec.stem === "string" ? itemRec.stem : "";
      const itemOpts = Array.isArray(itemRec.options)
        ? itemRec.options.filter((o): o is string => typeof o === "string")
        : [];
      if (itemOpts.length < 2) continue;
      const ci =
        typeof itemRec.correctIndex === "number" &&
        Number.isInteger(itemRec.correctIndex) &&
        itemRec.correctIndex >= 0 &&
        itemRec.correctIndex < itemOpts.length
          ? itemRec.correctIndex
          : itemRec.correctIndex === -1
            ? -1
            : 0;
      const statements = Array.isArray(itemRec.statements)
        ? itemRec.statements
            .filter((s): s is string => typeof s === "string" && Boolean(s.trim()))
            .slice(0, 6)
        : undefined;
      stimulusMcqs.push({
        stem: itemStem,
        ...(statements && statements.length > 0 ? { statements } : {}),
        ...(typeof itemRec.statementPrompt === "string" &&
        itemRec.statementPrompt.trim()
          ? { statementPrompt: itemRec.statementPrompt }
          : {}),
        options: itemOpts,
        correctIndex: ci,
        ...(typeof itemRec.explanation === "string" && itemRec.explanation.trim()
          ? { explanation: itemRec.explanation }
          : {}),
      });
    }
    if (stimulusMcqs.length > 0) {
      return {
        stem,
        options: [],
        correctIndex: -1,
        stimulusMcqs,
        ...(typeof record.instruction === "string" && record.instruction.trim()
          ? { instruction: record.instruction }
          : {}),
      };
    }
  }

  if (Array.isArray(record.options)) {
    const options = record.options.filter((option): option is string => typeof option === "string");
    if (options.length < 2) return null;
    const correctIndex =
      typeof record.correctIndex === "number" &&
      Number.isInteger(record.correctIndex) &&
      record.correctIndex >= 0 &&
      record.correctIndex < options.length
        ? record.correctIndex
        : record.correctIndex === -1
          ? -1
          : 0;
    const statements = Array.isArray(record.statements)
      ? record.statements
          .filter((s): s is string => typeof s === "string" && Boolean(s.trim()))
          .slice(0, 6)
      : undefined;
    return {
      stem,
      ...(statements && statements.length > 0 ? { statements } : {}),
      ...(typeof record.statementPrompt === "string" && record.statementPrompt.trim()
        ? { statementPrompt: record.statementPrompt }
        : {}),
      options,
      correctIndex,
      explanation: typeof record.explanation === "string" ? record.explanation : undefined,
    };
  }

  if (Array.isArray(record.parts)) {
    const passage =
      typeof record.passage === "string" && record.passage.trim() ? record.passage : undefined;
    const gapAnswers = Array.isArray(record.gapAnswers)
      ? record.gapAnswers
          .filter((answer): answer is string => typeof answer === "string")
          .slice(0, MAX_GAP_ANSWERS)
      : [];
    let tableCompletion: TableCompletion | undefined;
    if (record.tableCompletion && typeof record.tableCompletion === "object") {
      const entry = record.tableCompletion as Record<string, unknown>;
      const columns = Array.isArray(entry.columns)
        ? entry.columns.filter((column): column is string => typeof column === "string")
        : [];
      const readRows = (source: unknown) =>
        (Array.isArray(source) ? source : [])
          .slice(0, TABLE_COMPLETION_MAX_ROWS)
          .filter((row): row is unknown[] => Array.isArray(row))
          .map((row) => normalizeTableRow(row.map(tableCellFromUnknown), columns.length))
          .filter((row) => row.some((cell) => cell.gap || cell.text.trim()));
      const topRows = readRows(entry.topRows);
      const rows = readRows(entry.rows);
      if (columns.length >= 2 && (rows.length > 0 || topRows.length > 0)) {
        const caption =
          typeof entry.caption === "string" && entry.caption.trim() ? entry.caption : undefined;
        tableCompletion = {
          columns,
          rows,
          ...(topRows.length > 0 ? { topRows } : {}),
          ...(caption ? { caption } : {}),
        };
        trimTrailingBlankAnswers(gapAnswers);
      }
    }
    let matchingColumns: MatchingColumns | undefined;
    if (record.matchingColumns && typeof record.matchingColumns === "object") {
      const entry = record.matchingColumns as Record<string, unknown>;
      const rawRows = Array.isArray(entry.rows)
        ? entry.rows
            .filter((row): row is unknown[] => Array.isArray(row))
            .map((row) =>
              row.map((cell): string => {
                const cellRecord =
                  cell && typeof cell === "object" ? (cell as Record<string, unknown>) : null;
                if (typeof cellRecord?.text === "string") return cellRecord.text;
                return typeof cell === "string" ? cell : "";
              }),
            )
            .filter((row) => row.some((cell) => cell.trim()))
            .slice(0, MATCHING_COLUMNS_MAX_ROWS)
        : [];
      const width = matchingGridWidth(rawRows);
      const rows = rawRows.map((row) =>
        Array.from({ length: width }, (_, index) => row[index] ?? ""),
      );
      if (rows.length > 0) matchingColumns = { rows };
    }
    let sentenceOrder: SentenceOrder | undefined;
    if (record.sentenceOrder && typeof record.sentenceOrder === "object") {
      const entry = record.sentenceOrder as Record<string, unknown>;
      const sentences = Array.isArray(entry.sentences)
        ? entry.sentences.map((sentence) => (typeof sentence === "string" ? sentence : ""))
        : [];
      const positions = Array.isArray(entry.positions)
        ? entry.positions.map((position) => (typeof position === "number" ? position : Number.NaN))
        : [];
      const cleaned = cleanSentenceOrder({ sentences, positions });
      if (cleaned.ok) sentenceOrder = cleaned.value;
    }
    const parts = record.parts.flatMap((part) => {
      if (!part || typeof part !== "object") return [];
      const entry = part as Record<string, unknown>;
      if (typeof entry.text !== "string") return [];
      const parsed: CqPart = {
        key: typeof entry.key === "string" ? entry.key : "a",
        text: entry.text,
        marks: typeof entry.marks === "number" ? entry.marks : 1,
        answer: typeof entry.answer === "string" ? entry.answer : undefined,
      };
      const options = Array.isArray(entry.options)
        ? entry.options.filter((option): option is string => typeof option === "string")
        : [];
      if (options.length >= 2) {
        parsed.options = options;
        parsed.correctIndex =
          typeof entry.correctIndex === "number" &&
          Number.isInteger(entry.correctIndex) &&
          entry.correctIndex >= 0 &&
          entry.correctIndex < options.length
            ? entry.correctIndex
            : entry.correctIndex === -1
              ? -1
              : 0;
      }
      return [parsed];
    });
    return {
      stem,
      parts,
      ...(passage ? { passage } : {}),
      ...(gapAnswers.length ? { gapAnswers } : {}),
      ...(tableCompletion ? { tableCompletion } : {}),
      ...(matchingColumns ? { matchingColumns } : {}),
      ...(sentenceOrder ? { sentenceOrder } : {}),
    };
  }

  return null;
}

export function buildGroupSearchText(payload: GroupPayload) {
  const def = GROUP_KINDS[payload.groupKind];
  return [
    payload.label?.trim() || def?.label,
    payload.labelBn?.trim() || def?.labelBn,
    ...payload.items.flatMap((item) => [
      stripHtml(item.prompt),
      item.answer ? stripHtml(item.answer) : "",
    ]),
  ]
    .filter(Boolean)
    .join(" | ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
}

export function buildSearchText(type: QuestionTypeValue | "GROUP", payload: QuestionPayload) {
  if (isGroupPayload(payload)) return buildGroupSearchText(payload);
  const pieces: string[] = [stripHtml(payload.stem)];

  if (type === "MCQ" && isMcqPayload(payload)) {
    if (payload.stimulusMcqs?.length) {
      for (const sub of payload.stimulusMcqs) {
        pieces.push(stripHtml(sub.stem));
        if (sub.statements) pieces.push(...sub.statements.map(stripHtml));
        pieces.push(...sub.options.map(stripHtml));
        if (sub.explanation) pieces.push(stripHtml(sub.explanation));
      }
    } else {
      if (payload.statements) pieces.push(...payload.statements.map(stripHtml));
      pieces.push(...payload.options.map((option) => stripHtml(option)));
      if (payload.explanation) pieces.push(stripHtml(payload.explanation));
    }
  } else if (type === "CQ" && isCqPayload(payload)) {
    if (payload.passage) pieces.push(stripHtml(payload.passage));
    for (const part of payload.parts) {
      pieces.push(stripHtml(part.text));
      if (part.options) {
        pieces.push(...part.options.map((option) => stripHtml(option)));
      }
    }
    if (payload.gapAnswers) {
      pieces.push(...payload.gapAnswers.map((answer) => stripHtml(answer)));
    }
    if (payload.tableCompletion) {
      const table = payload.tableCompletion;
      if (table.caption) pieces.push(table.caption);
      pieces.push(...table.columns.map((column) => stripHtml(column)));
      for (const row of [...(table.topRows ?? []), ...table.rows]) {
        pieces.push(...row.map((cell) => stripHtml(cell.text)));
      }
    }
    if (payload.matchingColumns) {
      for (const row of payload.matchingColumns.rows) {
        pieces.push(...row.map((cell) => stripHtml(cell)));
      }
    }
    if (payload.sentenceOrder) {
      pieces.push(...payload.sentenceOrder.sentences.map((s) => stripHtml(s)));
    }
  }

  return pieces.filter(Boolean).join(" | ").replace(/\s+/g, " ").trim().slice(0, 4000);
}

export type QuestionValidation =
  | { ok: true; payload: QuestionPayload; marks: number; searchText: string }
  | { ok: false; error: string };

function cleanText(value: string, label: string, max = 8000) {
  const html = sanitizeRichHtml(typeof value === "string" ? value : "");
  const plain = stripHtml(html);
  if (!hasVisibleHtml(html)) return { ok: false as const, error: `${label} is required.` };
  if (plain.length > max) return { ok: false as const, error: `${label} is too long.` };
  return { ok: true as const, html };
}

function cleanTableCompletion(
  raw: TableCompletion,
): { ok: true; value: TableCompletion } | { ok: false; error: string } {
  const columns = (raw.columns ?? [])
    .map((column) => sanitizeRichHtml(column ?? "").trim())
    .filter((column) => stripHtml(column).length > 0)
    .slice(0, TABLE_COMPLETION_MAX_COLUMNS);
  if (columns.length < 2) return { ok: false, error: "The table needs at least two columns." };

  const width = columns.length;
  const cleanRows = (source: TableCell[][] | undefined) =>
    (Array.isArray(source) ? source : [])
      .slice(0, TABLE_COMPLETION_MAX_ROWS)
      .map((row) =>
        normalizeTableRow(
          (Array.isArray(row) ? row : []).map((cell) => ({
            text: sanitizeRichHtml(cell?.text ?? "").trim(),
            ...(cell?.gap ? { gap: true } : {}),
            ...(cell?.colSpan ? { colSpan: cell.colSpan } : {}),
          })),
          width,
        ),
      )
      .filter((row) => row.some((cell) => cell.gap || stripHtml(cell.text)));

  const topRows = cleanRows(raw.topRows);
  const rows = cleanRows(raw.rows);
  if (rows.length === 0 && topRows.length === 0)
    return { ok: false, error: "Add at least one row to the table." };
  if (
    !topRows.some((row) => row.some((cell) => cell.gap)) &&
    !rows.some((row) => row.some((cell) => cell.gap))
  )
    return { ok: false, error: "Mark at least one table cell as a gap." };

  const caption = stripHtml(sanitizeRichHtml(raw.caption ?? "")).slice(0, 200);
  return {
    ok: true,
    value: {
      columns,
      rows,
      ...(topRows.length > 0 ? { topRows } : {}),
      ...(caption ? { caption } : {}),
    },
  };
}

function cleanMatchingColumns(
  raw: MatchingColumns,
  options: { allowPartial?: boolean } = {},
): { ok: true; value: MatchingColumns } | { ok: false; error: string } {
  const rows = (raw.rows ?? [])
    .slice(0, MATCHING_COLUMNS_MAX_ROWS)
    .map((row) => (row ?? []).map((cell) => sanitizeRichHtml(cell ?? "").trim()))
    .filter((row) => row.some((cell) => stripHtml(cell).length > 0));
  if (rows.length === 0)
    return {
      ok: false,
      error: "Add at least one row to the matching table.",
    };
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (width < MATCHING_COLUMNS_MIN_COLUMNS)
    return {
      ok: false,
      error: "Each matching row needs at least two parts.",
    };
  if (width > MATCHING_COLUMNS_MAX_COLUMNS)
    return {
      ok: false,
      error: `A matching table can have at most ${MATCHING_COLUMNS_MAX_COLUMNS} columns.`,
    };
  const normalized = rows.map((row) =>
    Array.from({ length: width }, (_, index) => row[index] ?? ""),
  );
  if (options.allowPartial) {
    // Parts of sentences: a blank cell is a distractor, so only a row that fills
    // every column is a sentence; every column must still offer at least a part.
    if (!normalized.some((row) => row.every((cell) => stripHtml(cell).length > 0)))
      return {
        ok: false,
        error: "Add at least one row with a part in every column.",
      };
    return { ok: true, value: { rows: normalized } };
  }
  if (normalized.some((row) => row.some((cell) => !stripHtml(cell).length)))
    return {
      ok: false,
      error: "Each matching row needs a part in every column.",
    };
  return { ok: true, value: { rows: normalized } };
}

function cleanSentenceOrder(
  raw: SentenceOrder,
): { ok: true; value: SentenceOrder } | { ok: false; error: string } {
  const entries: { text: string; position: unknown }[] = [];
  (raw.sentences ?? []).forEach((sentence, index) => {
    if (stripHtml(sanitizeRichHtml(sentence ?? ""))) {
      entries.push({ text: sentence, position: raw.positions?.[index] });
    }
  });
  if (entries.length > SENTENCE_ORDER_MAX)
    return {
      ok: false,
      error: `A story can have at most ${SENTENCE_ORDER_MAX} sentences.`,
    };
  if (entries.length < SENTENCE_ORDER_MIN)
    return {
      ok: false,
      error: `Add at least ${SENTENCE_ORDER_MIN} sentences.`,
    };

  const sentences: string[] = [];
  const positions: number[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const cleaned = cleanText(entry.text, `Sentence (${String.fromCharCode(97 + index)})`, 2000);
    if (!cleaned.ok) return cleaned;
    sentences.push(cleaned.html);
    positions.push(entry.position as number);
  }

  const seen = new Set<number>();
  for (const position of positions) {
    if (
      !Number.isInteger(position) ||
      position < 1 ||
      position > sentences.length ||
      seen.has(position)
    ) {
      return {
        ok: false,
        error: `Each sentence needs a different position from 1 to ${sentences.length}.`,
      };
    }
    seen.add(position);
  }
  if (positions.every((position, index) => position === index + 1))
    return {
      ok: false,
      error: "The sentences are already in the correct order. Change the order they print in.",
    };
  return { ok: true, value: { sentences, positions } };
}

/**
 * Reads an in-paper payload edit back into the draft shape the question modal
 * submits, so a sheet edit is sanitised and saved like any other builder edit.
 * Group payloads are never edited as a single sheet block, so they map to null.
 */
export function draftFromPayload(payload: QuestionPayload): QuestionDraft | null {
  if (isGroupPayload(payload)) return null;
  if (isMcqPayload(payload)) {
    return {
      type: "MCQ",
      language: "EN",
      stem: payload.stem,
      options: payload.options,
      correctIndex: payload.correctIndex,
      explanation: payload.explanation ?? "",
      parts: [],
      marks: null,
      source: "",
      ...(payload.statements?.length ? { statements: payload.statements } : {}),
      ...(payload.statementPrompt ? { statementPrompt: payload.statementPrompt } : {}),
      ...(payload.stimulusMcqs?.length ? { stimulusMcqs: payload.stimulusMcqs } : {}),
      ...(payload.instruction ? { instruction: payload.instruction } : {}),
    };
  }
  return {
    type: "CQ",
    language: "EN",
    stem: payload.stem,
    options: [],
    correctIndex: -1,
    explanation: "",
    parts: payload.parts.map((part) => ({
      key: part.key,
      text: part.text,
      marks: part.marks,
      answer: part.answer ?? "",
      kind: part.options ? "mcq" : "text",
      options: part.options ?? [],
      correctIndex: part.correctIndex ?? -1,
    })),
    marks: null,
    source: "",
    passage: payload.passage,
    gapAnswers: payload.gapAnswers,
    tableCompletion: payload.tableCompletion,
    matchingColumns: payload.matchingColumns,
    sentenceOrder: payload.sentenceOrder,
  };
}

export function validateQuestionDraft(draft: QuestionDraft): QuestionValidation {
  // A single written question stores its prompt as part (a), a table-completion
  // question stores it in the table, and a matching question stores it in its
  // printed instruction, so the stem may be empty in all three cases.
  const stemIsOptional =
    draft.type === "CQ" &&
    !hasVisibleHtml(sanitizeRichHtml(draft.stem ?? "")) &&
    (draft.parts.some((part) => hasVisibleHtml(sanitizeRichHtml(part.text ?? ""))) ||
      Boolean(draft.tableCompletion) ||
      Boolean(draft.matchingColumns) ||
      Boolean(draft.sentenceOrder));
  const stem = stemIsOptional
    ? { ok: true as const, html: "" }
    : cleanText(draft.stem, "Question text", 20000);
  if (!stem.ok) return stem;

  if (draft.type === "MCQ") {
    if (Array.isArray(draft.stimulusMcqs) && draft.stimulusMcqs.length > 0) {
      const cleanedSubs: StimulusMcqItem[] = [];
      for (let qIdx = 0; qIdx < draft.stimulusMcqs.length; qIdx += 1) {
        const sub = draft.stimulusMcqs[qIdx];
        const subStem = cleanText(
          sub.stem ?? "",
          `Question ${qIdx + 1} text`,
          10000,
        );
        if (!subStem.ok) return subStem;

        const subOpts: string[] = [];
        for (let i = 0; i < MCQ_OPTION_KEYS.length; i += 1) {
          const opt = cleanText(
            sub.options?.[i] ?? "",
            `Question ${qIdx + 1} Option ${MCQ_OPTION_KEYS[i]}`,
            2000,
          );
          if (!opt.ok) return opt;
          subOpts.push(opt.html);
        }

        const ci =
          Number.isInteger(sub.correctIndex) &&
          sub.correctIndex >= -1 &&
          sub.correctIndex < subOpts.length
            ? sub.correctIndex
            : -1;

        const statements: string[] = [];
        for (const st of sub.statements ?? []) {
          const cleanSt = sanitizeRichHtml(st);
          if (stripHtml(cleanSt)) statements.push(cleanSt);
        }

        const statementPrompt = sub.statementPrompt?.trim()
          ? sanitizeRichHtml(sub.statementPrompt)
          : undefined;

        let explanation: string | undefined;
        if (sub.explanation?.trim()) {
          const parsedExp = cleanText(
            sub.explanation,
            `Question ${qIdx + 1} explanation`,
            5000,
          );
          if (!parsedExp.ok) return parsedExp;
          explanation = parsedExp.html;
        }

        cleanedSubs.push({
          stem: subStem.html,
          ...(statements.length > 0 ? { statements } : {}),
          ...(statementPrompt ? { statementPrompt } : {}),
          options: subOpts,
          correctIndex: ci,
          ...(explanation ? { explanation } : {}),
        });
      }

      const marks =
        draft.marks !== null && Number.isFinite(draft.marks) && draft.marks > 0
          ? Math.min(draft.marks, 100)
          : cleanedSubs.length;

      const payload: McqPayload = {
        stem: stem.html,
        options: [],
        correctIndex: -1,
        stimulusMcqs: cleanedSubs,
        ...(draft.instruction?.trim()
          ? { instruction: draft.instruction.trim().slice(0, 300) }
          : {}),
      };

      return {
        ok: true,
        payload,
        marks,
        searchText: buildSearchText("MCQ", payload),
      };
    }

    const options: string[] = [];
    for (let index = 0; index < MCQ_OPTION_KEYS.length; index += 1) {
      const option = cleanText(
        draft.options[index] ?? "",
        `Option ${MCQ_OPTION_KEYS[index]}`,
        2000,
      );
      if (!option.ok) return option;
      options.push(option.html);
    }

    if (
      !Number.isInteger(draft.correctIndex) ||
      draft.correctIndex < -1 ||
      draft.correctIndex >= options.length
    ) {
      return { ok: false, error: "Choose the correct option." };
    }

    let explanation: string | undefined;
    if (draft.explanation.trim()) {
      const parsed = cleanText(draft.explanation, "Explanation", 10000);
      if (!parsed.ok) return parsed;
      explanation = parsed.html;
    }

    const cleanedStatements = (draft.statements ?? [])
      .map((s) => sanitizeRichHtml(s))
      .filter((s) => stripHtml(s).length > 0)
      .slice(0, 6);
    const cleanedStatementPrompt = draft.statementPrompt?.trim().slice(0, 200);

    const marks =
      draft.marks !== null && Number.isFinite(draft.marks) && draft.marks > 0
        ? Math.min(draft.marks, 100)
        : 1;
    const payload: McqPayload = {
      stem: stem.html,
      ...(cleanedStatements.length > 0 ? { statements: cleanedStatements } : {}),
      ...(cleanedStatements.length > 0 && cleanedStatementPrompt
        ? { statementPrompt: cleanedStatementPrompt }
        : {}),
      options,
      correctIndex: draft.correctIndex,
      explanation,
    };

    return {
      ok: true,
      payload,
      marks,
      searchText: buildSearchText("MCQ", payload),
    };
  }

  let passage: string | undefined;
  if ((draft.passage ?? "").trim()) {
    const parsed = cleanText(draft.passage ?? "", "Text in the box", 20000);
    if (!parsed.ok) return parsed;
    passage = parsed.html;
  }

  let tableCompletion: TableCompletion | undefined;
  if (draft.tableCompletion) {
    const parsed = cleanTableCompletion(draft.tableCompletion);
    if (!parsed.ok) return parsed;
    tableCompletion = parsed.value;
  }

  let matchingColumns: MatchingColumns | undefined;
  if (draft.matchingColumns) {
    const parsed = cleanMatchingColumns(draft.matchingColumns, {
      allowPartial: draft.questionTypeKey?.trim().toLowerCase() === PARTS_OF_SENTENCES_KEY,
    });
    if (!parsed.ok) return parsed;
    matchingColumns = parsed.value;
  }

  let sentenceOrder: SentenceOrder | undefined;
  if (draft.sentenceOrder) {
    const parsed = cleanSentenceOrder(draft.sentenceOrder);
    if (!parsed.ok) return parsed;
    sentenceOrder = parsed.value;
  }

  const rawGapAnswers = (draft.gapAnswers ?? [])
    .slice(0, MAX_GAP_ANSWERS)
    .map((answer) => sanitizeRichHtml(answer ?? "").trim());
  // A table keeps one answer slot per gap, so a blank middle answer does not
  // shift the rest; a gap-fill paragraph only stores the answers it has.
  const gapAnswers = tableCompletion
    ? trimTrailingBlankAnswers(rawGapAnswers)
    : rawGapAnswers.filter(Boolean);

  const parts: CqPart[] = [];
  let totalMarks = 0;

  for (const rawPart of draft.parts) {
    const key = rawPart.key.trim().toLowerCase();
    if (!/^[a-z]$/.test(key)) continue;
    if (!hasVisibleHtml(rawPart.text)) continue;

    const part = cleanText(rawPart.text, `Part (${key})`, 10000);
    if (!part.ok) return part;

    const marks =
      Number.isFinite(rawPart.marks) && rawPart.marks > 0 ? Math.min(rawPart.marks, 100) : 1;

    const entry: CqPart = { key, text: part.html, marks };

    if (rawPart.kind === "mcq") {
      const options: string[] = [];
      for (let index = 0; index < MCQ_OPTION_KEYS.length; index += 1) {
        const option = cleanText(
          rawPart.options[index] ?? "",
          `Option ${romanOptionKey(index)} of part (${key})`,
          2000,
        );
        if (!option.ok) return option;
        options.push(option.html);
      }
      if (
        !Number.isInteger(rawPart.correctIndex) ||
        rawPart.correctIndex < -1 ||
        rawPart.correctIndex >= options.length
      ) {
        return {
          ok: false,
          error: `Choose the correct option for part (${key}).`,
        };
      }
      entry.options = options;
      entry.correctIndex = rawPart.correctIndex;
    } else if (rawPart.answer.trim()) {
      const answer = cleanText(rawPart.answer, `Answer for part (${key})`, 10000);
      if (!answer.ok) return answer;
      entry.answer = answer.html;
    }

    parts.push(entry);
    totalMarks += marks;
  }

  if (parts.length === 0) {
    const marks =
      draft.marks !== null && Number.isFinite(draft.marks) && draft.marks > 0
        ? Math.min(draft.marks, 100)
        : 1;
    const emptyPayload: CqPayload = {
      stem: stem.html,
      parts: [],
      ...(passage ? { passage } : {}),
      ...(tableCompletion ? { tableCompletion } : {}),
      ...(matchingColumns ? { matchingColumns } : {}),
      ...(sentenceOrder ? { sentenceOrder } : {}),
      ...(gapAnswers.some(Boolean) ? { gapAnswers } : {}),
    };
    return {
      ok: true,
      payload: emptyPayload,
      marks,
      searchText: buildSearchText("CQ", emptyPayload),
    };
  }

  const payload: CqPayload = {
    stem: stem.html,
    parts,
    ...(passage ? { passage } : {}),
    ...(tableCompletion ? { tableCompletion } : {}),
    ...(matchingColumns ? { matchingColumns } : {}),
    ...(sentenceOrder ? { sentenceOrder } : {}),
    ...(gapAnswers.some(Boolean) ? { gapAnswers } : {}),
  };
  return {
    ok: true,
    payload,
    marks: Math.min(totalMarks, 100),
    searchText: buildSearchText("CQ", payload),
  };
}

export function readDraftFromForm(formData: FormData): QuestionDraft {
  const text = (key: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const type: QuestionTypeValue = text("type") === "CQ" ? "CQ" : "MCQ";
  const languageValue = text("language");
  const language: QuestionLanguageValue = ["BN", "EN", "MIXED"].includes(languageValue)
    ? (languageValue as QuestionLanguageValue)
    : "BN";
  const marks = Number.parseFloat(text("marks"));
  const index = (key: string) => {
    const value = Number.parseInt(text(key), 10);
    return Number.isInteger(value) ? value : -1;
  };
  const partKeys = new Set<string>();
  for (const key of formData.keys()) {
    const match = /^part_([a-z])$/.exec(key);
    if (match) partKeys.add(match[1]);
  }

  return {
    type,
    language,
    stem: text("stem"),
    options: MCQ_OPTION_KEYS.map((_, optionIndex) => text(`option_${optionIndex}`)),
    correctIndex: index("correctIndex"),
    explanation: text("explanation"),
    parts: Array.from(partKeys)
      .sort()
      .map((key) => ({
        key,
        text: text(`part_${key}`),
        marks: Number.parseFloat(text(`part_${key}_marks`)) || 1,
        answer: text(`part_${key}_answer`),
        kind: text(`part_${key}_kind`) === "mcq" ? "mcq" : "text",
        options: MCQ_OPTION_KEYS.map((_, optionIndex) => text(`part_${key}_option_${optionIndex}`)),
        correctIndex: index(`part_${key}_correctIndex`),
      })),
    marks: Number.isFinite(marks) ? marks : null,
    source: text("source").slice(0, 200),
    passage: text("passage"),
    gapAnswers: Array.from({ length: MAX_GAP_ANSWERS }, (_, gapIndex) =>
      text(`gap_answer_${gapIndex}`),
    ),
    ...(text("questionTypeKey") ? { questionTypeKey: text("questionTypeKey") } : {}),
    ...(readTableFromForm(text) ?? {}),
    ...(readMatchingColumnsFromForm(text) ?? {}),
    ...(readSentenceOrderFromForm(text) ?? {}),
    ...(readStimulusMcqsFromForm(text) ?? {}),
    ...(readMcqStatementsFromForm(text) ?? {}),
  };
}

function readMcqStatementsFromForm(text: (key: string) => string) {
  const raw = text("mcqStatementsJson");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const statements = parsed
      .filter((s): s is string => typeof s === "string")
      .slice(0, 6);
    const statementPrompt = text("mcqStatementPrompt");
    return {
      statements,
      ...(statementPrompt ? { statementPrompt } : {}),
    };
  } catch {
    return null;
  }
}

function readStimulusMcqsFromForm(text: (key: string) => string) {
  const raw = text("stimulusMcqsJson");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const stimulusMcqs: StimulusMcqItem[] = parsed
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object"))
      .map((entry) => ({
        stem: typeof entry.stem === "string" ? entry.stem : "",
        ...(Array.isArray(entry.statements)
          ? {
              statements: entry.statements.filter(
                (s): s is string => typeof s === "string",
              ),
            }
          : {}),
        ...(typeof entry.statementPrompt === "string"
          ? { statementPrompt: entry.statementPrompt }
          : {}),
        options: Array.isArray(entry.options)
          ? entry.options.map((o) => (typeof o === "string" ? o : ""))
          : ["", "", "", ""],
        correctIndex:
          typeof entry.correctIndex === "number" ? entry.correctIndex : -1,
        ...(typeof entry.explanation === "string"
          ? { explanation: entry.explanation }
          : {}),
      }));
    const instruction = text("stimulusInstruction");
    return {
      stimulusMcqs,
      ...(instruction ? { instruction } : {}),
    };
  } catch {
    return null;
  }
}

function readSentenceOrderFromForm(text: (key: string) => string) {
  if (text("so_present") !== "1") return null;
  const count = Number.parseInt(text("so_count"), 10);
  if (!Number.isInteger(count) || count <= 0)
    return { sentenceOrder: { sentences: [], positions: [] } };
  const sentences: string[] = [];
  const positions: number[] = [];
  for (let index = 0; index < Math.min(count, SENTENCE_ORDER_MAX); index += 1) {
    const sentence = text(`so_sentence_${index}`);
    if (!sentence) continue;
    sentences.push(sentence);
    const position = Number.parseInt(text(`so_pos_${index}`), 10);
    positions.push(Number.isInteger(position) ? position : Number.NaN);
  }
  return { sentenceOrder: { sentences, positions } };
}

function readMatchingColumnsFromForm(text: (key: string) => string) {
  if (text("mc_present") !== "1") return null;
  const parsedColumns = Number.parseInt(text("mc_col_count"), 10);
  const columnCount = Number.isInteger(parsedColumns)
    ? Math.min(Math.max(parsedColumns, MATCHING_COLUMNS_MIN_COLUMNS), MATCHING_COLUMNS_MAX_COLUMNS)
    : MATCHING_COLUMNS_DEFAULT_COLUMNS;
  const rowCount = Number.parseInt(text("mc_row_count"), 10);
  const rows =
    Number.isInteger(rowCount) && rowCount > 0
      ? Array.from({ length: Math.min(rowCount, MATCHING_COLUMNS_MAX_ROWS) }, (_, rowIndex) =>
          Array.from({ length: columnCount }, (_, columnIndex) =>
            text(`mc_cell_${rowIndex}_${columnIndex}`),
          ),
        ).filter((row) => row.some(Boolean))
      : [];
  return { matchingColumns: { rows } };
}

function readTableFromForm(text: (key: string) => string) {
  const readRows = (source: unknown, width: number) =>
    (Array.isArray(source) ? source : [])
      .slice(0, TABLE_COMPLETION_MAX_ROWS)
      .filter((row): row is unknown[] => Array.isArray(row))
      .map((row) => normalizeTableRow(row.map(tableCellFromUnknown), width))
      .filter((row) => row.some((cell) => cell.gap || cell.text.trim()));

  const posted = text("tc_json");
  if (posted) {
    try {
      const parsed = JSON.parse(posted) as Partial<TableCompletion>;
      const columns = Array.isArray(parsed.columns)
        ? parsed.columns
            .filter((column): column is string => typeof column === "string")
            .slice(0, TABLE_COMPLETION_MAX_COLUMNS)
        : [];
      if (columns.length >= 2) {
        const topRows = readRows(parsed.topRows, columns.length);
        const rows = readRows(parsed.rows, columns.length);
        return {
          tableCompletion: {
            caption: text("tc_caption"),
            columns,
            rows,
            ...(topRows.length > 0 ? { topRows } : {}),
          },
        };
      }
    } catch {
      // A broken hidden field falls back to the individual inputs.
    }
  }

  const colCount = Number.parseInt(text("tc_col_count"), 10);
  if (!Number.isInteger(colCount) || colCount < 2) return null;
  const rowCount = Number.parseInt(text("tc_row_count"), 10);
  const columns = Array.from({ length: colCount }, (_, columnIndex) =>
    text(`tc_col_${columnIndex}`),
  );
  const rows =
    Number.isInteger(rowCount) && rowCount > 0
      ? Array.from({ length: rowCount }, (_, rowIndex) =>
          columns.map((_, columnIndex) => ({
            text: text(`tc_cell_${rowIndex}_${columnIndex}`),
            gap: text(`tc_gap_${rowIndex}_${columnIndex}`) === "on",
          })),
        )
      : [];
  return {
    tableCompletion: { caption: text("tc_caption"), columns, rows },
  };
}

export function emptyDraft(type: QuestionTypeValue = "MCQ"): QuestionDraft {
  return {
    type,
    language: "BN",
    stem: "",
    options: ["", "", "", ""],
    correctIndex: 0,
    explanation: "",
    parts: [],
    marks: type === "MCQ" ? 1 : null,
    source: "",
  };
}
