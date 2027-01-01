/**
 * Primary (class 1–5) papers are built from named sections. Each section is one
 * GROUP question: a list of small uniform items, a per-item mark and an
 * optional "answer any N of them" rule.
 */

import { toBengaliDigits } from "@/lib/pdf/print-options";

export type GroupShape = "pair" | "topic" | "mcq" | "matching" | "table";

/**
 * How a question type is authored and printed. Group shapes collect small items
 * into one section; `parts` is one stem with lettered sub-questions (সৃজনশীল);
 * `gap_fill` is a boxed reference text above a paragraph with (a)–(e) gaps;
 * `table_completion` is a boxed reference text above a ruled table whose cells
 * carry the gaps (i)–(v).
 */
export type SectionShape =
  | GroupShape
  | "parts"
  | "gap_fill"
  | "table_completion"
  | "mcq_stimulus";

export type GroupLayout = "block" | "inline";

const GROUP_LAYOUTS: GroupLayout[] = ["block", "inline"];

export function isGroupLayout(value: unknown): value is GroupLayout {
  return typeof value === "string" && GROUP_LAYOUTS.includes(value as GroupLayout);
}

const GROUP_SHAPES: GroupShape[] = [
  "pair",
  "topic",
  "mcq",
  "matching",
  "table",
];

export function isGroupShape(value: unknown): value is GroupShape {
  return typeof value === "string" && GROUP_SHAPES.includes(value as GroupShape);
}

export const SECTION_SHAPES: { value: SectionShape; label: string }[] = [
  { value: "pair", label: "Item and answer" },
  { value: "topic", label: "Written answer" },
  { value: "mcq", label: "Multiple choice" },
  { value: "matching", label: "Matching columns" },
  { value: "table", label: "Form rows" },
  { value: "parts", label: "Stem with lettered parts" },
  { value: "gap_fill", label: "Boxed text with lettered gaps" },
  { value: "table_completion", label: "Boxed text with a table to complete" },
  { value: "mcq_stimulus", label: "Stimulus with multiple-choice questions" },
];

export const SECTION_SHAPE_VALUES = SECTION_SHAPES.map((shape) => shape.value);

export function isSectionShape(value: unknown): value is SectionShape {
  return (
    typeof value === "string" &&
    SECTION_SHAPE_VALUES.includes(value as SectionShape)
  );
}

/** The Question.type a type of this shape is stored as. */
export const SHAPE_STORAGE_TYPE: Record<SectionShape, "MCQ" | "CQ"> = {
  pair: "CQ",
  topic: "CQ",
  mcq: "MCQ",
  matching: "CQ",
  table: "CQ",
  parts: "CQ",
  gap_fill: "CQ",
  table_completion: "CQ",
  mcq_stimulus: "MCQ",
};

/** Gaps a gap-fill question prints: (a) … (e). */
export const GAP_FILL_COUNT = 5;

/** The 2nd-paper word-box gap question prints ten gaps: (a) … (j). */
export const GAP_FILL_WORDS_COUNT = 10;

/** The common table-completion paper asks for five answers: (i) … (v). */
export const TABLE_COMPLETION_DEFAULT_GAPS = 5;

/**
 * The word-box gap types share the GAP_FILL shape with the 1st-paper passage
 * type, so their keys alone select the ten-gap authoring and printing layout.
 */
export const GAP_FILL_WORDS_KEY = "gap_fill_words";
/** The verb-form box prints the same word box and ten gaps. */
export const RIGHT_FORM_OF_VERBS_BOX_KEY = "right_form_of_verbs_box";

/**
 * The suffix/prefix type is stored as TOPIC, but prints as one paragraph with
 * five "(a) ______ (root) ______" gaps under the board instruction.
 */
export const SUFFIX_PREFIX_KEY = "suffix_prefix";

/** The preposition type is stored as TOPIC and prints as one five-gap paragraph. */
export const PREPOSITION_KEY = "preposition";

/** The connectors type prints as one five-gap paragraph too. */
export const CONNECTORS_KEY = "connectors";

/**
 * The punctuation type prints one unpunctuated passage under the board
 * instruction, the whole item worth five marks.
 */
export const MCQ_STIMULUS_KEY = "mcq_stimulus";

export const PUNCTUATION_KEY = "punctuation";

/** Both gap types whose box prints one ruled cell per entry. */
export function isWordBoxKey(key: string | null | undefined) {
  const normalized = key?.trim().toLowerCase();
  return (
    normalized === GAP_FILL_WORDS_KEY ||
    normalized === RIGHT_FORM_OF_VERBS_BOX_KEY
  );
}

export function isGapFillWordsType(
  type: { key: string; shape: SectionShape } | null | undefined,
) {
  return Boolean(
    type && type.shape === "gap_fill" && isWordBoxKey(type.key),
  );
}

/** Gaps a gap-fill type authors: ten for the word-box type, five otherwise. */
export function gapFillCount(
  type: { key: string; shape: SectionShape } | null | undefined,
) {
  return isGapFillWordsType(type) ? GAP_FILL_WORDS_COUNT : GAP_FILL_COUNT;
}

/**
 * The words of a word box. Authors separate entries with commas so an entry of
 * two words ("look after") stays one word; plain text without commas is read as
 * space-separated single words, the format older rows were saved in.
 */
export function wordBoxEntries(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  return (trimmed.includes(",") ? trimmed.split(",") : trimmed.split(/\s+/))
    .map((entry) => entry.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** The authoring value of a word box: its entries as a comma-separated list. */
export function wordBoxCommaList(text: string) {
  return wordBoxEntries(text).join(", ");
}

/**
 * Reorders a printed word box so its entries never follow the answer order.
 * The box is display only, so shuffling it leaves the answers untouched.
 */
export function shuffleWordBox(
  text: string,
  random: () => number = Math.random,
) {
  const entries = wordBoxEntries(text);
  if (entries.length < 2) return text;
  const shuffled = [...entries];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.min(index, Math.floor(random() * (index + 1)));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }
  if (shuffled.every((entry, index) => entry === entries[index])) {
    [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
  }
  const list = shuffled.join(", ");
  return /^<p>[\s\S]*<\/p>$/i.test(text.trim()) ? `<p>${list}</p>` : list;
}

/**
 * The Information Transfer type is stored as TOPIC until the registry row is
 * repointed, so its key decides the authoring layout as well as the shape.
 */
export function isTableCompletionType(
  type: { key: string; shape: SectionShape } | null | undefined,
) {
  if (!type) return false;
  return (
    type.shape === "table_completion" ||
    (type.shape === "topic" &&
      type.key.trim().toLowerCase() === "information_transfer")
  );
}

/**
 * The Parts of Sentences type shares the MATCHING shape with the two-column
 * one, but its columns hold unequal lists: every row that is complete in all
 * columns is one answer, and a part in a single column is a distractor.
 */
export const PARTS_OF_SENTENCES_KEY = "parts_of_sentences";

export function isPartsOfSentencesType(
  type: { key: string; shape: SectionShape } | null | undefined,
) {
  if (!type) return false;
  return (
    type.shape === "matching" &&
    type.key.trim().toLowerCase() === PARTS_OF_SENTENCES_KEY
  );
}

/**
 * The three-column matching type shares the MATCHING shape with the two-column
 * one, so its key alone selects the A/B/C authoring and printing layout. The
 * parts-of-sentences type uses the same grid with its own layout rules.
 */
export function isMatchingColumnsType(
  type: { key: string; shape: SectionShape } | null | undefined,
) {
  if (!type) return false;
  return (
    type.shape === "matching" &&
    (type.key.trim().toLowerCase() === "matching_columns" ||
      type.key.trim().toLowerCase() === PARTS_OF_SENTENCES_KEY)
  );
}

/**
 * The story-sentence ordering type rides the TOPIC shape, so its key alone
 * selects the authoring and printing layout.
 */
export function isSentenceOrderType(
  type: { key: string; shape: SectionShape } | null | undefined,
) {
  if (!type) return false;
  return type.key.trim().toLowerCase() === "rearrange_sentences";
}

export type VerticalMathOperator = "+" | "-" | "×" | "÷";

export type VerticalMath = {
  /** Stacked numbers from top to bottom (2 to 5 rows). */
  numbers: string[];
  operator: VerticalMathOperator;
};

export function formatVerticalMathPrompt(vm: VerticalMath): string {
  return vm.numbers.join(` ${vm.operator} `);
}

export type WritingGrid = {
  /** Number of columns per row (e.g. 5–10). */
  columns: number;
  /**
   * Cells in row-major order. Empty string "" prints as an empty writable box;
   * non-empty text prints pre-filled inside the cell. Partial last rows trim cleanly.
   */
  cells: string[];
  /** Optional merged top row (e.g. scrambled letters/numbers for Rearrange). */
  headerText?: string;
  /** Optional cell height in mm for printing (default 10.5mm). */
  cellHeightMm?: number;
};

export function normalizeWritingGrid(raw: unknown): WritingGrid | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const rec = raw as Record<string, unknown>;
  const rawCols = Number(rec.columns);
  const columns = Number.isFinite(rawCols)
    ? Math.min(12, Math.max(2, Math.round(rawCols)))
    : 8;
  let cells: string[] = [];
  if (Array.isArray(rec.cells)) {
    cells = rec.cells
      .slice(0, 60)
      .map((c) => (typeof c === "string" ? c.trim().slice(0, 40) : ""));
  } else if (typeof rec.boxCount === "number" && Number.isFinite(rec.boxCount)) {
    const count = Math.min(60, Math.max(1, Math.round(rec.boxCount)));
    cells = Array.from({ length: count }, () => "");
  }
  if (cells.length === 0) return undefined;
  const headerText =
    typeof rec.headerText === "string" && rec.headerText.trim()
      ? rec.headerText.trim().slice(0, 300)
      : undefined;
  const rawH = Number(rec.cellHeightMm);
  const cellHeightMm =
    Number.isFinite(rawH) && rawH >= 6 && rawH <= 24 ? rawH : undefined;
  return {
    columns,
    cells,
    ...(headerText ? { headerText } : {}),
    ...(cellHeightMm ? { cellHeightMm } : {}),
  };
}

export type GroupItem = {
  prompt: string;
  answer?: string;
  meta?: string;
  imageUrl?: string;
  imageUrls?: string[];
  verticalMath?: VerticalMath;
  writingGrid?: WritingGrid;
  options?: string[];
  correctIndex?: number;
  /** The chapter this item comes from; two items of one section may differ. */
  chapterId?: string;
};

export type GroupPayload = {
  groupKind: string;
  items: GroupItem[];
  perItemMarks: number;
  /** Print every item but ask for only N answers. null = answer every item. */
  choose: number | null;
  /** A custom instruction chosen by the author; it replaces the section default. */
  instruction?: string;
  /**
   * Display metadata copied from the section type when the section is saved, so
   * old papers keep printing the same way even if the type is later edited.
   */
  shape?: GroupShape;
  label?: string;
  labelBn?: string;
  defaultInstruction?: string;
  defaultInstructionBn?: string;
  /** How the items print: a column/grid of items or one flowing comma line. */
  layout?: GroupLayout;
};

export type GroupKindDef = {
  key: string;
  label: string;
  labelBn: string;
  instruction: string;
  instructionBn: string;
  shape: GroupShape;
  perItemMarks: number;
  defaultChoose: number;
  defaultGroupDisplay?: "list" | "grouped" | "inline";
};

/** One class+subject pair a section type is offered for. */
export type SectionTypeTarget = {
  classId: string;
  subjectId: string;
  level: number;
  isDefault: boolean;
};

/** A section type as the UI needs it (built-in defs and DB rows share this shape). */
export type SectionTypeOption = Omit<GroupKindDef, "shape"> & {
  shape: SectionShape;
  id: string;
  targets: SectionTypeTarget[];
  classLevels: number[];
  order: number;
  isActive: boolean;
  /** Set for one class+subject: checked first in the generation picker. */
  defaultSelected?: boolean;
};

/** The part of a question type the authoring forms need. */
export type QuestionTypeOption = {
  key: string;
  label: string;
  labelBn: string;
  shape: SectionShape;
  perItemMarks: number;
  order: number;
  instruction: string;
  instructionBn: string;
};

export function toQuestionTypeOption(type: {
  key: string;
  label: string;
  labelBn: string;
  shape: SectionShape;
  perItemMarks: number;
  order: number;
  instruction: string;
  instructionBn: string;
}): QuestionTypeOption {
  return {
    key: type.key,
    label: type.label,
    labelBn: type.labelBn,
    shape: type.shape,
    perItemMarks: type.perItemMarks,
    order: type.order,
    instruction: type.instruction,
    instructionBn: type.instructionBn,
  };
}

export const PRIMARY_MIN_LEVEL = -1;
export const PRIMARY_MAX_LEVEL = 5;

export function isPrimaryLevel(
  level: number | null | undefined,
): level is number {
  return typeof level === "number" && Number.isInteger(level)
    ? level >= PRIMARY_MIN_LEVEL && level <= PRIMARY_MAX_LEVEL
    : false;
}

export const GROUP_KINDS: Record<string, GroupKindDef> = {
  word_meaning: {
    key: "word_meaning",
    label: "Word meaning",
    labelBn: "শব্দার্থ",
    instruction: "Write the meaning of the following words:",
    instructionBn: "নিচের শব্দগুলোর অর্থ লিখ:",
    shape: "pair",
    perItemMarks: 1,
    defaultChoose: 10,
  },
  sentence_making: {
    key: "sentence_making",
    label: "Make sentences",
    labelBn: "বাক্য গঠন",
    instruction: "Make sentences with the following words:",
    instructionBn: "নিচের শব্দগুলো দিয়ে বাক্য গঠন কর:",
    shape: "pair",
    perItemMarks: 1,
    defaultChoose: 5,
  },
  conjunct: {
    key: "conjunct",
    label: "Conjunct letters",
    labelBn: "যুক্তবর্ণ",
    instruction: "Join the letters and write the words:",
    instructionBn: "বর্ণগুলো যুক্ত করে শব্দ গঠন কর:",
    shape: "pair",
    perItemMarks: 1,
    defaultChoose: 5,
  },
  fill_blank: {
    key: "fill_blank",
    label: "Fill in the blanks",
    labelBn: "শূন্যস্থান পূরণ",
    instruction: "Fill in the blanks:",
    instructionBn: "শূন্যস্থান পূরণ কর:",
    shape: "pair",
    perItemMarks: 1,
    defaultChoose: 10,
  },
  matching: {
    key: "matching",
    label: "Matching",
    labelBn: "মিলকরণ",
    instruction: "Match the left column with the right column:",
    instructionBn: "বাম দিকের সাথে ডান দিকের শব্দ মিলাও:",
    shape: "matching",
    perItemMarks: 1,
    defaultChoose: 5,
  },
  punctuation: {
    key: "punctuation",
    label: "Punctuation",
    labelBn: "বিরাম চিহ্ন",
    instruction: "Use the correct punctuation marks:",
    instructionBn: "সঠিক বিরাম চিহ্ন বসাও:",
    shape: "pair",
    perItemMarks: 1,
    defaultChoose: 5,
  },
  rearrange: {
    key: "rearrange",
    label: "Rearrange",
    labelBn: "সাজানো",
    instruction: "Rearrange the words to make sentences:",
    instructionBn: "শব্দগুলো সাজিয়ে বাক্য তৈরি কর:",
    shape: "pair",
    perItemMarks: 1,
    defaultChoose: 5,
  },
  short_answer: {
    key: "short_answer",
    label: "Short questions",
    labelBn: "সংক্ষিপ্ত প্রশ্ন",
    instruction: "Answer the following questions:",
    instructionBn: "নিচের প্রশ্নগুলোর উত্তর দাও:",
    shape: "pair",
    perItemMarks: 2,
    defaultChoose: 5,
  },
  letter: {
    key: "letter",
    label: "Letter/Application",
    labelBn: "পত্র/আবেদন",
    instruction: "Write a letter or an application:",
    instructionBn: "পত্র/আবেদন লিখ:",
    shape: "topic",
    perItemMarks: 10,
    defaultChoose: 1,
  },
  essay: {
    key: "essay",
    label: "Essay",
    labelBn: "রচনা",
    instruction: "Write an essay:",
    instructionBn: "রচনা লিখ:",
    shape: "topic",
    perItemMarks: 10,
    defaultChoose: 1,
  },
  poem: {
    key: "poem",
    label: "Poem",
    labelBn: "কবিতা",
    instruction: "Recite the poem:",
    instructionBn: "কবিতা আবৃত্তি কর:",
    shape: "topic",
    perItemMarks: 10,
    defaultChoose: 1,
  },
  form_fill: {
    key: "form_fill",
    label: "Fill in a form",
    labelBn: "ফরম পূরণ",
    instruction: "Fill in the form:",
    instructionBn: "ফরম পূরণ কর:",
    shape: "table",
    perItemMarks: 2,
    defaultChoose: 5,
  },
  oral: {
    key: "oral",
    label: "Oral",
    labelBn: "মৌখিক",
    instruction: "Answer orally:",
    instructionBn: "মৌখিকভাবে উত্তর দাও:",
    shape: "topic",
    perItemMarks: 5,
    defaultChoose: 1,
  },
  mcq: {
    key: "mcq",
    label: "Tick the correct answer",
    labelBn: "সঠিক উত্তরে টিক",
    instruction: "Tick the correct answer:",
    instructionBn: "সঠিক উত্তরে টিক দাও:",
    shape: "mcq",
    perItemMarks: 1,
    defaultChoose: 10,
  },
};

export const GROUP_KIND_LIST = Object.values(GROUP_KINDS);

export function groupKindDef(key: string | null | undefined) {
  return key ? GROUP_KINDS[key] ?? null : null;
}

export function isGroupKind(key: string | null | undefined): key is string {
  return Boolean(key && GROUP_KINDS[key]);
}

/** Marks this section prints: per-item marks × how many answers are required. */
export function sectionMarks(payload: GroupPayload) {
  const count = payload.choose ?? payload.items.length;
  return Math.round(payload.perItemMarks * Math.max(0, count) * 2) / 2;
}

export function sectionAnswerCount(payload: GroupPayload) {
  return payload.choose ?? payload.items.length;
}

export function sectionInstruction(payload: GroupPayload, bengali: boolean) {
  if (payload.instruction?.trim()) return payload.instruction.trim();
  const def = groupKindDef(payload.groupKind);
  const base = bengali
    ? payload.defaultInstructionBn?.trim() ||
      def?.instructionBn ||
      "নিচের অংশটি সমাধান কর:"
    : payload.defaultInstruction?.trim() ||
      def?.instruction ||
      "Answer the following:";
  const count = payload.choose ?? payload.items.length;
  if (count < payload.items.length) {
    return `${base} (${bengali ? `যে কোনো ${toBengaliDigits(count)}টি` : `answer any ${count}`})`;
  }
  return base;
}

/** Bengali letters used for section items: (ক), (খ), (গ) … (ঠ), (ড) … */
export const GROUP_ITEM_LABELS_BN = [
  "ক", "খ", "গ", "ঘ", "ঙ", "চ", "ছ", "জ", "ঝ", "ঞ",
  "ট", "ঠ", "ড", "ঢ", "ণ", "ত", "থ", "দ", "ধ", "ন",
  "প", "ফ", "ব", "ভ", "ম", "য", "র", "ল", "শ", "ষ",
] as const;

export function groupItemLabel(index: number, bengali: boolean) {
  if (bengali) {
    return GROUP_ITEM_LABELS_BN[index] ?? String(index + 1);
  }
  return String(index + 1);
}

/** Matching prints the right column keyed (১)(২)… in Bengali and (A)(B)… in English. */
export function matchingRightLabel(index: number, bengali: boolean) {
  if (bengali) return toBengaliDigits(index + 1);
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

/** Matching sections print the right column shuffled; the seed keeps print and PDF identical. */
export function stableShuffle<T>(items: T[], seed: string): T[] {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    state ^= seed.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }
  const random = () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const next = [...items];
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [next[index], next[swap]] = [next[swap], next[index]];
  }
  return next;
}
