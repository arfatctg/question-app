import type { SectionTypeOption } from "@/lib/group-kinds";
import {
  groupKindDef,
  CONNECTORS_KEY,
  isWordBoxKey,
  MCQ_STIMULUS_KEY,
  PREPOSITION_KEY,
  PUNCTUATION_KEY,
  RIGHT_FORM_OF_VERBS_BOX_KEY,
  stableShuffle,
  SUFFIX_PREFIX_KEY,
} from "@/lib/group-kinds";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import type {
  PaperBuilderItem,
  PaperGroupSection,
  PaperQuestionSnapshot,
  PaperSectionTitle,
} from "@/lib/paper-types";
import {
  CQ_PART_LABELS_BN,
  cqPartKey,
  isCqPayload,
  isGroupPayload,
  isStimulusMcqPayload,
  romanOptionKey,
  type SentenceOrder,
} from "@/lib/questions";

/** A run of questions of one type, in the order the paper shows them. */
export type PaperGroup = {
  key: string;
  /** The teacher's heading; empty means "use the type's name". */
  title: string;
  label: string;
  labelBn: string;
  /** Answer any N; null means every question counts. */
  choose: number | null;
  instruction: string;
  hideTitle: boolean;
  /** Hide the mark printed beside each question of the group. */
  hideMarks: boolean;
  /** Restart question numbering from 1 for this group. */
  resetNumbering?: boolean;
  /** "grouped" numbers the whole group as one question with (a), (b) …; "inline" prints items comma-separated under one number. */
  display: "list" | "grouped" | "inline";
  /** Part dividers: whether the black banner prints behind the title. */
  partBackground?: boolean;
  /** Part dividers: false prints the title in normal weight instead of bold. */
  partBold?: boolean;
  /** Part dividers: how the title sits inside the banner. */
  partAlign?: PaperPartAlign;
  /** Part dividers: the question the banner prints before, when it sits
   * among a group's questions. */
  anchorQuestionId?: string;
  items: PaperBuilderItem[];
};

export type PaperPartAlign = "left" | "center" | "right";

export type PaperGroupTypeLabel = Pick<SectionTypeOption, "key" | "label" | "labelBn"> & {
  defaultGroupDisplay?: "list" | "grouped" | "inline";
};

/**
 * The group a question belongs to. The question-type registry key is the
 * stable identity; imported Bengali type names cover rows the registry has not
 * linked, and the plain type is the last resort. A GROUP row (a primary
 * paper's own section) is a block of its own.
 */
export function paperGroupKey(snapshot: PaperQuestionSnapshot): string {
  if (snapshot.type === "GROUP") return `group:${snapshot.questionId}`;
  if (
    snapshot.questionTypeKey?.trim().toLowerCase() === MCQ_STIMULUS_KEY ||
    isStimulusMcqPayload(snapshot.payload)
  ) {
    return "mcq";
  }
  return (
    snapshot.questionTypeKey?.trim() ||
    snapshot.sourceType?.trim() ||
    snapshot.type
  );
}

export function isGroupBlock(key: string) {
  return key.startsWith("group:");
}

/**
 * A board-style divider such as “Part B : Writing (30 Marks)”. Parts hold no
 * questions; the key carries their identity, the title is what prints.
 */
export const PART_GROUP_PREFIX = "part:";

export function isPartGroup(key: string) {
  return key.startsWith(PART_GROUP_PREFIX);
}

/** A client-minted part key, e.g. part:m3kx9a2f. */
export function newPartGroupKey() {
  return `${PART_GROUP_PREFIX}${Date.now().toString(36)}${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

const PASSAGE_GROUP_KEYS = new Set(["seen_passage", "unseen_passage"]);

/** The bold line printed above a Seen/Unseen comprehension passage. */
export const PASSAGE_INSTRUCTION =
  "Read the passage. Than answer the question below.";

/** The instruction printed with each boxed gap-fill passage. */
export const GAP_FILL_GROUP_KEY = "gap_fill_passage";
export const GAP_FILL_INSTRUCTION =
  "Read the following text and fill in each gap with a suitable word based on the information of the text.";
export const GAP_FILL_INSTRUCTION_BN =
  "উদ্দীপকটি পড়ে তথ্য অনুসারে প্রতিটি শূন্যস্থানে উপযুক্ত শব্দ বসাও।";

/** The 2nd-paper word-box variant: ten gaps filled from a printed word box. */
export const GAP_FILL_WORDS_GROUP_KEY = "gap_fill_words";
export const GAP_FILL_WORDS_INSTRUCTION =
  "Fill in the blanks with the words from the box. You may need to change the forms of some of the words. You may need to use one word more than once.";
export const GAP_FILL_WORDS_INSTRUCTION_BN =
  "বাক্স থেকে শব্দ নিয়ে শূন্যস্থান পূরণ কর। প্রয়োজনে কিছু শব্দের রূপ পরিবর্তন করতে হতে পারে এবং কিছু শব্দ একাধিকবার ব্যবহার করতে হতে পারে।";

/** The 2nd-paper verb-box variant: ten verb forms filled from a printed box. */
export const GAP_FILL_VERBS_INSTRUCTION =
  "Complete the following text with right form of the verbs given in the box.";
export const GAP_FILL_VERBS_INSTRUCTION_BN =
  "বক্সে দেওয়া ক্রিয়াগুলোর সঠিক রূপ ব্যবহার করে নিচের অনুচ্ছেদটি সম্পূর্ণ করো।";

/** The 2nd-paper suffix/prefix variant: five roots changed in a paragraph. */
export const SUFFIX_PREFIX_INSTRUCTION =
  "Complete the text adding suffixes, prefixes or the both with the root words given in the parenthesis.";
export const SUFFIX_PREFIX_INSTRUCTION_BN =
  "বন্ধনীতে দেওয়া মূল শব্দের সাথে suffix, prefix বা উভয় যোগ করে অনুচ্ছেদটির শূন্যস্থানগুলো পূর্ণ করো।";

/** The preposition variant: one paragraph with five blanks, no roots shown. */
export const PREPOSITION_INSTRUCTION =
  "Complete the text with suitable prepositions.";
export const PREPOSITION_INSTRUCTION_BN =
  "উপযুক্ত preposition ব্যবহার করে অনুচ্ছেদটির শূন্যস্থানগুলো পূর্ণ করো।";

/** The connectors variant: one paragraph with five bare blanks. */
export const CONNECTORS_INSTRUCTION =
  "Complete the passage using suitable connectors.";
export const CONNECTORS_INSTRUCTION_BN =
  "উপযুক্ত connector ব্যবহার করে অনুচ্ছেদটি সম্পূর্ণ করো।";

/** The board's punctuation item: one unpunctuated passage worth five marks. */
export const PUNCTUATION_INSTRUCTION =
  "Use capitals and punctuation marks where necessary in the following text.";
export const PUNCTUATION_INSTRUCTION_BN =
  "নিচের অনুচ্ছেদে প্রয়োজনীয় বড় হাতের অক্ষর ও বিরাম চিহ্ন বসাও।";

/** The instruction a gap-fill question prints, chosen by its registry key. */
export function gapFillInstruction(
  questionTypeKey: string | null | undefined,
  bengali: boolean,
) {
  const key = questionTypeKey?.trim().toLowerCase();
  if (key === PUNCTUATION_KEY) {
    return bengali ? PUNCTUATION_INSTRUCTION_BN : PUNCTUATION_INSTRUCTION;
  }
  if (key === RIGHT_FORM_OF_VERBS_BOX_KEY) {
    return bengali ? GAP_FILL_VERBS_INSTRUCTION_BN : GAP_FILL_VERBS_INSTRUCTION;
  }
  if (key === GAP_FILL_WORDS_GROUP_KEY) {
    return bengali ? GAP_FILL_WORDS_INSTRUCTION_BN : GAP_FILL_WORDS_INSTRUCTION;
  }
  if (key === SUFFIX_PREFIX_KEY) {
    return bengali ? SUFFIX_PREFIX_INSTRUCTION_BN : SUFFIX_PREFIX_INSTRUCTION;
  }
  if (key === PREPOSITION_KEY) {
    return bengali ? PREPOSITION_INSTRUCTION_BN : PREPOSITION_INSTRUCTION;
  }
  if (key === CONNECTORS_KEY) {
    return bengali ? CONNECTORS_INSTRUCTION_BN : CONNECTORS_INSTRUCTION;
  }
  return bengali ? GAP_FILL_INSTRUCTION_BN : GAP_FILL_INSTRUCTION;
}

/**
 * A gap-fill question carries its own instruction, so the group prints no
 * separate section heading.
 */
export function isGapFillGroup(key: string) {
  const normalized = key.trim().toLowerCase();
  return (
    normalized === GAP_FILL_GROUP_KEY ||
    normalized === SUFFIX_PREFIX_KEY ||
    normalized === PREPOSITION_KEY ||
    normalized === CONNECTORS_KEY ||
    isWordBoxKey(normalized)
  );
}

/**
 * The punctuation item prints like a gap question — instruction and mark on one
 * line above the passage — but it is not a gap fill, so it stays out of
 * `isGapFillGroup` and the editor never opens the gap-answer inputs.
 */
export function isPunctuationGroup(key: string) {
  return key.trim().toLowerCase() === PUNCTUATION_KEY;
}

/** The instruction printed above a table-completion passage. */
export const TABLE_COMPLETION_INSTRUCTION =
  "Read the passage. Complete the table below with information from the passage.";
export const TABLE_COMPLETION_INSTRUCTION_BN =
  "অনুচ্ছেদটি পড়ে নিচের সারণিটি তথ্য দিয়ে পূরণ করো।";

export function tableCompletionInstruction(
  caption: string | undefined,
  bengali: boolean,
) {
  const name = (caption ?? "").trim();
  if (!name) {
    return bengali
      ? TABLE_COMPLETION_INSTRUCTION_BN
      : TABLE_COMPLETION_INSTRUCTION;
  }
  return bengali
    ? `${name} সম্পর্কিত অনুচ্ছেদটি পড়ে নিচের সারণিটি তথ্য দিয়ে পূরণ করো।`
    : `Read the passage on ${name}. Complete the table below with information from the passage.`;
}

/** A group whose questions all print the table-completion layout. */
export function isTableCompletionGroup(items: PaperBuilderItem[]) {
  return (
    items.length > 0 &&
    items.every((item) => {
      const payload = item.snapshot.payload;
      return isCqPayload(payload) && Boolean(payload.tableCompletion);
    })
  );
}

/** Joins quoted names the way a printed instruction lists them. */
function quotedList(items: string[], conjunction: string) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${conjunction} ${items[items.length - 1]}`;
}

/** The instruction printed above a columns matching question. */
export function matchingColumnsInstruction(
  count: number,
  columnCount: number,
  bengali: boolean,
) {
  const total = count > 0 ? count : 5;
  if (bengali) {
    const names = Array.from({ length: Math.max(columnCount, 1) }, (_, index) =>
      `'${CQ_PART_LABELS_BN[index] ?? index + 1}'`,
    );
    return `কলাম ${quotedList(names, "ও")}-এর অংশগুলো মিলিয়ে ${toBengaliDigits(total)}টি সম্পূর্ণ বাক্য লেখ।`;
  }
  const names = Array.from({ length: Math.max(columnCount, 1) }, (_, index) =>
    `'${String.fromCharCode(65 + index)}'`,
  );
  return `Match the parts of sentences given in columns ${quotedList(names, "and")} to write ${total} complete sentences.`;
}

export function matchingColumnHeadings(
  bengali: boolean,
  columnCount: number,
): readonly string[] {
  const count = Math.min(Math.max(Math.floor(columnCount), 1), 26);
  return Array.from({ length: count }, (_, index) =>
    bengali
      ? `কলাম ${CQ_PART_LABELS_BN[index] ?? index + 1}`
      : `Column ${String.fromCharCode(65 + index)}`,
  );
}

/** (a), (b) … down the first column; (i), (ii) … down every other column. */
export function matchingColumnLabel(column: number, index: number) {
  return column === 0 ? `(${cqPartKey(index)})` : `(${romanOptionKey(index)})`;
}

/** One complete sentence from its parts, keeping punctuation attached. */
export function matchingColumnSentence(row: readonly string[]) {
  let sentence = "";
  for (const cell of row) {
    const part = cell.trim();
    if (!part) continue;
    if (!sentence) {
      sentence = part;
      continue;
    }
    sentence += /^[,.;:!?)]/.test(part) ? part : ` ${part}`;
  }
  return sentence;
}

/** A permutation with no element left at its own index. */
function withoutFixedPoints(order: number[]) {
  const result = [...order];
  const length = result.length;
  for (let index = 0; index < length; index += 1) {
    if (result[index] !== index) continue;
    const partner = (index + 1) % length;
    [result[index], result[partner]] = [result[partner], result[index]];
  }
  return result;
}

/**
 * Display order for a column after the first (1, 2 …). Seeded from the row
 * text so the printed paper and the PDF always agree, and never left in row
 * order so no row prints beside its own part.
 */
export function matchingColumnOrder(
  rows: readonly (readonly string[])[],
  column: number,
) {
  const indexes = rows.map((_, index) => index);
  if (indexes.length < 2) return indexes;
  const seed = `matching-columns-${column}:${rows
    .map((row) => row.join("\u0001"))
    .join("\u0002")}`;
  return withoutFixedPoints(stableShuffle(indexes, seed));
}

/** A group whose questions all print the three-column matching layout. */
export function isMatchingColumnsGroup(items: PaperBuilderItem[]) {
  return (
    items.length > 0 &&
    items.every((item) => {
      const payload = item.snapshot.payload;
      return isCqPayload(payload) && Boolean(payload.matchingColumns);
    })
  );
}

/** The instruction printed above a parts-of-sentences question. */
export function partsOfSentencesInstruction(count: number, bengali: boolean) {
  const total = count > 0 ? count : 5;
  return bengali
    ? `নিচের ছকে প্রতিটি কলাম থেকে অংশ নিয়ে ${toBengaliDigits(total)}টি বাক্য তৈরি কর।`
    : `Make ${total} sentences using parts of sentences from each column of the table below.`;
}

/** Rows with a part in every column; each one is a sentence of the answer. */
export function matchingCompleteRows(rows: readonly (readonly string[])[]) {
  return rows.filter(
    (row) => row.length > 0 && row.every((cell) => cell.trim().length > 0),
  );
}

export type PartsOfSentencesColumn = {
  /** Display order: column 0 as authored, later columns stably shuffled. */
  entries: { text: string; row: number }[];
};

/**
 * The columns of a parts-of-sentences table, each with only its own parts.
 * Columns hold unequal numbers of entries: a part with no row to complete is a
 * distractor, and the table prints the tallest column's height.
 */
export function partsOfSentencesColumns(
  rows: readonly (readonly string[])[],
): PartsOfSentencesColumn[] {
  const columnCount = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const columns: PartsOfSentencesColumn[] = [];
  for (let column = 0; column < columnCount; column += 1) {
    const entries = rows
      .map((row, index) => ({ text: row[column]?.trim() ?? "", row: index }))
      .filter((entry) => entry.text);
    if (column === 0 || entries.length < 2) {
      columns.push({ entries });
      continue;
    }
    const seed = `parts-of-sentences-${column}:${entries
      .map((entry) => entry.text)
      .join("\u0001")}`;
    const order = withoutFixedPoints(
      stableShuffle(
        entries.map((_, index) => index),
        seed,
      ),
    );
    columns.push({ entries: order.map((index) => entries[index]) });
  }
  return columns;
}

/** The instruction printed above a story-sentence ordering question. */
export const SENTENCE_ORDER_INSTRUCTION =
  "Put the following parts of the story in correct order to make the whole story. Only the corresponding numbers of the sentences need to be written.";
export const SENTENCE_ORDER_INSTRUCTION_BN =
  "নিচের অংশগুলো সঠিক ক্রমে সাজিয়ে সম্পূর্ণ গল্প তৈরি করো। শুধু বাক্যগুলোর ক্রমিক নম্বর লিখতে হবে।";

export function sentenceOrderInstruction(bengali: boolean) {
  return bengali ? SENTENCE_ORDER_INSTRUCTION_BN : SENTENCE_ORDER_INSTRUCTION;
}

/** (a), (b) … down the printed sentence list. */
export function sentenceOrderLabel(index: number) {
  return `(${cqPartKey(index)})`;
}

/** The printed sentence letters in story order. */
export function sentenceOrderSequence(positions: readonly number[]) {
  const sequence: string[] = [];
  for (let position = 1; position <= positions.length; position += 1) {
    const index = positions.indexOf(position);
    if (index < 0) return [];
    sequence.push(cqPartKey(index));
  }
  return sequence;
}

/** The answer key, e.g. "b d c f h a g e". */
export function sentenceOrderAnswer(positions: readonly number[]) {
  return sentenceOrderSequence(positions).join(" ");
}

/**
 * Scrambles a story that is already in order. Seeded from the text so the
 * printed paper and the PDF agree, and never left in story order.
 */
export function sentenceOrderFromStory(
  sentences: readonly string[],
): SentenceOrder {
  const cleaned = sentences
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const indexes = cleaned.map((_, index) => index);
  const seed = `sentence-order:${cleaned.join("\u0002")}`;
  const printed = withoutFixedPoints(stableShuffle(indexes, seed));
  return {
    sentences: printed.map((index) => cleaned[index]),
    positions: printed.map((index) => index + 1),
  };
}

/** A group whose questions all print the story-ordering layout. */
export function isSentenceOrderGroup(items: PaperBuilderItem[]) {
  return (
    items.length > 0 &&
    items.every((item) => {
      const payload = item.snapshot.payload;
      return (
        isCqPayload(payload) &&
        (payload.sentenceOrder?.sentences.length ?? 0) > 0
      );
    })
  );
}

/**
 * A printed blank: the paper's own number or letter ("1)", "(ii)", "iii.") and
 * its ruled or dotted answer line. Scans often keep both, so the renderer must
 * drop them and print only its own (i), (ii) label.
 */
const GAP_MARKER =
  /(?:(?<![\w])(?:\(\s*(?:\d{1,2}|x{0,2}(?:ix|iv|vi{0,3}|i{1,3}|v))\s*\)|(?:\d{1,2}|x{0,2}(?:ix|iv|vi{0,3}|i{1,3}|v))[).])\s*(?:_{2,}|…+|\.{3,}|·{2,})|_{2,})/i;

/** A printed number or letter with no answer line after it, at the cell's end. */
const TRAILING_GAP_LABEL =
  /(^|\s)(?:\(\s*(?:\d{1,2}|x{0,2}(?:ix|iv|vi{0,3}|i{1,3}|v))\s*\)|(?:\d{1,2}|x{0,2}(?:ix|iv|vi{0,3}|i{1,3}|v))[).])\s*$/i;

/** A cell that holds nothing but the printed answer line. */
const LEADER_ONLY = /^\s*(?:_{2,}|…{2,}|\.{3,}|·{2,})\s*$/i;

/**
 * A table gap cell usually holds only the blank, but imported questions can
 * carry prose around it ("born in 1942 and died i) _____"). Splits the cell
 * text so the renderer can put the computed gap label in the marker's place.
 */
export function splitGapCellText(text: string) {
  if (LEADER_ONLY.test(text)) return { before: "", after: "" };
  const match = GAP_MARKER.exec(text);
  if (match) {
    return {
      before: text.slice(0, match.index),
      after: text.slice(match.index + match[0].length),
    };
  }
  const trailing = TRAILING_GAP_LABEL.exec(text);
  if (trailing) {
    return {
      before: text.slice(0, trailing.index) + trailing[1],
      after: "",
    };
  }
  return { before: text, after: "" };
}

/** The mark line of a gap-fill question, e.g. 1×5=5. */
export function gapFillMarksFormula(
  marks: number | null | undefined,
  gaps: number,
  format: (value: number) => string = (value) => String(value),
) {
  const count = gaps >= 1 ? gaps : 5;
  if (marks == null || marks <= 0) return "";
  const perGap = marks / count;
  if (!Number.isInteger(perGap)) return format(marks);
  return `${format(perGap)}×${format(count)}=${format(marks)}`;
}

/**
 * Seen and Unseen passages are reading material, not questions: they print
 * without a number or a mark and add nothing to the paper's total.
 */
export function isPassageGroup(key: string) {
  return PASSAGE_GROUP_KEYS.has(
    key.trim().toLowerCase().replace(/[\s-]+/g, "_"),
  );
}

/**
 * The shared multiple-choice type, named bilingually on every paper, including
 * a CQ paper that carries an MCQ section.
 */
export const MCQ_TYPE_KEY = "bohunirbachoni";
export const MCQ_TYPE_LABEL = "MCQ/বহুনির্বাচনি প্রশ্ন";

/** The type's names, preferring the registry, then the imported name. */
export function typeLabelFor(
  question: {
    type: PaperQuestionSnapshot["type"];
    questionTypeKey?: string | null;
    sourceType?: string | null;
  },
  sectionTypes: readonly PaperGroupTypeLabel[] = [],
): { label: string; labelBn: string } {
  const key = question.questionTypeKey?.trim();
  if (key?.toLowerCase() === MCQ_TYPE_KEY) {
    return { label: MCQ_TYPE_LABEL, labelBn: MCQ_TYPE_LABEL };
  }
  if (key) {
    const match = sectionTypes.find((type) => type.key === key);
    if (match) return { label: match.label, labelBn: match.labelBn };
  }

  const imported = question.sourceType?.trim();
  if (imported && imported !== "CQ" && imported !== "MCQ" && imported !== "GROUP") {
    return { label: imported, labelBn: imported };
  }

  if (question.type === "MCQ")
    return { label: "Multiple choice", labelBn: "বহুনির্বাচনি প্রশ্ন" };
  if (question.type === "CQ")
    return { label: "Creative questions", labelBn: "সৃজনশীল প্রশ্ন" };
  return { label: question.type, labelBn: question.type };
}

export function resolveTypeLabel(
  snapshot: PaperQuestionSnapshot,
  sectionTypes: readonly PaperGroupTypeLabel[] = [],
): { label: string; labelBn: string } {
  if (snapshot.type === "GROUP" && isGroupPayload(snapshot.payload)) {
    const def = groupKindDef(snapshot.payload.groupKind);
    const label =
      snapshot.payload.label?.trim() ||
      def?.label ||
      snapshot.payload.groupKind ||
      "Section";
    const labelBn =
      snapshot.payload.labelBn?.trim() || def?.labelBn || label;
    return { label, labelBn };
  }

  return typeLabelFor(snapshot, sectionTypes);
}

export function activeMcqGroupKey(
  items: readonly { snapshot: PaperQuestionSnapshot }[],
): string {
  const regularMcq = items.find(
    (it) =>
      it.snapshot.type === "MCQ" &&
      !isStimulusMcqPayload(it.snapshot.payload) &&
      it.snapshot.questionTypeKey?.trim().toLowerCase() !== MCQ_STIMULUS_KEY,
  );
  return regularMcq ? paperGroupKey(regularMcq.snapshot) : "mcq";
}

export function resolvedPaperGroupKey(
  snapshot: PaperQuestionSnapshot,
  activeMcqKey: string,
): string {
  if (
    snapshot.questionTypeKey?.trim().toLowerCase() === MCQ_STIMULUS_KEY ||
    isStimulusMcqPayload(snapshot.payload)
  ) {
    return activeMcqKey;
  }
  return paperGroupKey(snapshot);
}

/**
 * Buckets the flat list by type. Saved sections supply the order and the
 * teacher's titles; a group the saved list does not know appears where its
 * first question does. Groups with no questions disappear.
 */
export function groupPaperItems(
  items: readonly PaperBuilderItem[],
  sections: readonly PaperSectionTitle[] = [],
  sectionTypes: readonly PaperGroupTypeLabel[] = [],
): PaperGroup[] {
  const activeMcqKey = activeMcqGroupKey(items);

  const buckets = new Map<string, PaperBuilderItem[]>();
  for (const item of items) {
    const key = resolvedPaperGroupKey(item.snapshot, activeMcqKey);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }

  const saved = new Map<
    string,
    {
      title: string;
      choose: number | null;
      instruction: string;
      hideTitle: boolean;
      hideMarks: boolean;
      resetNumbering: boolean;
      display: "list" | "grouped" | "inline";
      partBackground?: boolean;
      partBold?: boolean;
      partAlign?: PaperPartAlign;
      anchorQuestionId?: string;
    }
  >();
  const order: string[] = [];
  for (const section of sections) {
    const key = section.key.trim();
    if (!key || saved.has(key)) continue;
    const part = isPartGroup(key);
    if (!part && !buckets.has(key)) continue;
    saved.set(key, {
      title: section.title,
      choose:
        typeof section.choose === "number" && section.choose >= 1
          ? Math.floor(section.choose)
          : null,
      instruction: section.instruction?.trim() ?? "",
      hideTitle: section.hideTitle === true,
      hideMarks: section.hideMarks === true,
      resetNumbering: section.resetNumbering === true,
      display:
        section.display === "grouped"
          ? "grouped"
          : section.display === "inline"
            ? "inline"
            : "list",
      partBackground: section.partBackground,
      partBold: section.partBold,
      partAlign: section.partAlign,
      anchorQuestionId: section.anchorQuestionId,
    });
    order.push(key);
  }
  const defaultDisplayFor = (key: string): "list" | "grouped" | "inline" => {
    const normalized = key.trim().toLowerCase();
    const match = sectionTypes.find(
      (entry) =>
        entry.key.trim().toLowerCase() === normalized ||
        entry.label.trim().toLowerCase() === normalized ||
        entry.labelBn.trim().toLowerCase() === normalized,
    );
    return match?.defaultGroupDisplay ?? "list";
  };
  for (const key of buckets.keys()) {
    if (!saved.has(key)) {
      saved.set(key, {
        title: "",
        choose: null,
        instruction: "",
        hideTitle: false,
        hideMarks: false,
        resetNumbering: false,
        display: defaultDisplayFor(key),
      });
      order.push(key);
    }
  }

  return order.map((key) => {
    const groupItems = buckets.get(key) ?? [];
    const meta = saved.get(key)!;
    if (isPartGroup(key)) {
      return {
        key,
        title: meta.title.trim(),
        label: "Part",
        labelBn: "অংশ",
        choose: null,
        instruction: "",
        hideTitle: false,
        hideMarks: false,
        display: "list" as const,
        partBackground: meta.partBackground,
        partBold: meta.partBold,
        partAlign: meta.partAlign,
        anchorQuestionId: meta.anchorQuestionId,
        items: groupItems,
      };
    }
    const { label, labelBn } = resolveTypeLabel(groupItems[0].snapshot, sectionTypes);
    return {
      key,
      title: meta.title.trim(),
      label,
      labelBn,
      choose: meta.choose,
      instruction: meta.instruction,
      hideTitle: meta.hideTitle,
      hideMarks: meta.hideMarks,
      ...(meta.resetNumbering ? { resetNumbering: true } : {}),
      display: meta.display,
      items: groupItems,
    };
  });
}

/** The flat list the rest of the builder works with, in group order. */
export function flattenGroups(groups: readonly PaperGroup[]): {
  items: PaperBuilderItem[];
  sections: PaperGroupSection[];
} {
  return {
    items: groups.flatMap((group) => group.items),
    sections: sectionRowsFromGroups(groups),
  };
}

/** The saved-section rows for a group list, part dividers included. */
export function sectionRowsFromGroups(
  groups: readonly PaperGroup[],
): PaperGroupSection[] {
  return groups.map(
    ({
      key,
      title,
      label,
      labelBn,
      choose,
      instruction,
      hideTitle,
      hideMarks,
      resetNumbering,
      display,
      partBackground,
      partBold,
      partAlign,
      anchorQuestionId,
    }) => ({
      key,
      title,
      label,
      labelBn,
      ...(choose != null ? { choose } : {}),
      ...(instruction ? { instruction } : {}),
      ...(hideTitle ? { hideTitle } : {}),
      ...(hideMarks ? { hideMarks } : {}),
      ...(resetNumbering ? { resetNumbering: true } : {}),
      ...(display === "grouped" || display === "inline" ? { display } : {}),
      ...(partBackground === false ? { partBackground: false } : {}),
      ...(partBold === false ? { partBold: false } : {}),
      ...(partAlign ? { partAlign } : {}),
      ...(anchorQuestionId ? { anchorQuestionId } : {}),
    }),
  );
}

/** A part divider placed among a group's questions. */
export type PartPlacement = {
  partKey: string;
  groupKey: string;
  beforeQuestionId: string;
};

/**
 * Where each part divider sits inside a group. A part whose anchor is no longer
 * in the paper has no entry and renders as its own block.
 */
export function partPlacements(
  groups: readonly PaperGroup[],
): Map<string, PartPlacement> {
  const owner = new Map<string, string>();
  for (const group of groups) {
    if (isPartGroup(group.key)) continue;
    for (const item of group.items) owner.set(item.questionId, group.key);
  }
  const placements = new Map<string, PartPlacement>();
  for (const group of groups) {
    if (!isPartGroup(group.key)) continue;
    const anchor = group.anchorQuestionId?.trim();
    if (!anchor) continue;
    const groupKey = owner.get(anchor);
    if (!groupKey) continue;
    placements.set(group.key, {
      partKey: group.key,
      groupKey,
      beforeQuestionId: anchor,
    });
  }
  return placements;
}

/** The parts printing before one question, in paper order. */
export function partsBefore(
  groups: readonly PaperGroup[],
  placements: ReadonlyMap<string, PartPlacement>,
  groupKey: string,
  questionId: string,
): PaperGroup[] {
  return groups.filter((group) => {
    const placement = placements.get(group.key);
    return (
      placement != null &&
      placement.groupKey === groupKey &&
      placement.beforeQuestionId === questionId
    );
  });
}

export function groupHeading(
  group: Pick<PaperGroup, "title" | "label" | "labelBn">,
  bengali: boolean,
) {
  return group.title.trim() || (bengali ? group.labelBn : group.label);
}

type MarksGroup = {
  key?: string;
  items: readonly { marks: number }[];
  choose: number | null;
};

/** Marks a group contributes: only the required answers count. */
export function groupEffectiveMarks(group: MarksGroup) {
  if (group.key && isPassageGroup(group.key)) return 0;
  const count =
    group.choose != null && group.choose >= 1
      ? Math.min(group.choose, group.items.length)
      : group.items.length;
  return group.items
    .slice(0, count)
    .reduce((sum, item) => sum + item.marks, 0);
}

export function effectivePaperMarks(groups: readonly MarksGroup[]) {
  return groups.reduce((sum, group) => sum + groupEffectiveMarks(group), 0);
}

/** The “(answer any N)” note alone, or "" when the group answers every item. */
export function groupPickNote(
  group: Pick<PaperGroup, "choose" | "items">,
  bengali: boolean,
  format: (value: number) => string = (value) => String(value),
) {
  if (
    group.choose == null ||
    group.choose < 1 ||
    group.choose >= group.items.length
  ) {
    return "";
  }
  const pick = bengali
    ? `যে কোনো ${format(group.choose)}টি`
    : `answer any ${format(group.choose)}`;
  return `(${pick})`;
}

/** The instruction and “answer any” note printed under a group heading. */
export function groupMetaLine(
  group: Pick<PaperGroup, "choose" | "instruction" | "items">,
  bengali: boolean,
  format: (value: number) => string = (value) => String(value),
) {
  const instruction = group.instruction.trim();
  const pick = groupPickNote(group, bengali, format);
  if (!pick) return instruction;
  return instruction ? `${instruction} ${pick}` : pick;
}

/** True when the group prints as one numbered question with sub-questions. */
export function isGroupedGroup(
  group: Pick<PaperGroup, "key" | "display">,
) {
  return (
    (group.display === "grouped" || group.display === "inline") &&
    !isGroupBlock(group.key)
  );
}

/** Extracts the stem or single written part HTML for inline comma-separated rendering. */
export function inlineItemHtml(payload: PaperQuestionSnapshot["payload"]): string {
  if ("stem" in payload && typeof payload.stem === "string" && payload.stem.trim()) {
    return payload.stem;
  }
  if (isCqPayload(payload) && payload.parts.length > 0) {
    return payload.parts.map((part) => part.text).filter(Boolean).join(" ");
  }
  return "";
}

/** (a), (b) … in English and (ক), (খ) … in Bengali. */
export function groupedSubLabel(index: number, bengali: boolean) {
  if (bengali) return CQ_PART_LABELS_BN[index] ?? String(index + 1);
  return index < 26 ? String.fromCharCode(97 + index) : String(index + 1);
}

export type PaperGroupNumbering = {
  /** Flat groups: questionId → 1, 2 … */
  question: Map<string, number>;
  /** Grouped groups: group key → the one main number. */
  group: Map<string, number>;
  /** Grouped groups: questionId → a, b … (without brackets). */
  sub: Map<string, string>;
};

/**
 * Numbers a paper's groups: every question of a list group takes the next
 * number; a grouped group takes one number and its questions become sub-items.
 */
export function groupNumbering(
  groups: readonly PaperGroup[],
  bengali: boolean,
): PaperGroupNumbering {
  const question = new Map<string, number>();
  const group = new Map<string, number>();
  const sub = new Map<string, string>();
  let next = 0;
  for (const entry of groups) {
    if (isPassageGroup(entry.key)) continue;
    if (entry.resetNumbering) next = 0;
    if (isGroupedGroup(entry)) {
      next += 1;
      group.set(entry.key, next);
      entry.items.forEach((item, index) =>
        sub.set(item.questionId, groupedSubLabel(index, bengali)),
      );
    } else {
      for (const item of entry.items) {
        next += 1;
        question.set(item.questionId, next);
        if (isStimulusMcqPayload(item.snapshot.payload)) {
          next += Math.max(0, (item.snapshot.payload.stimulusMcqs?.length ?? 1) - 1);
        }
      }
    }
  }
  return { question, group, sub };
}

/** The marks formula a grouped section prints, e.g. 1×10=10. */
export function groupMarksFormula(
  group: MarksGroup,
  format: (value: number) => string = (value) => String(value),
) {
  if (group.key && isPassageGroup(group.key)) return "";
  const count =
    group.choose != null && group.choose >= 1
      ? Math.min(group.choose, group.items.length)
      : group.items.length;
  if (count === 0) return "";
  const judged = group.items.slice(0, count);
  const perItem = judged[0].marks;
  if (!judged.every((item) => item.marks === perItem)) {
    return format(groupEffectiveMarks(group));
  }
  return `${format(perItem)}×${format(count)}=${format(perItem * count)}`;
}
