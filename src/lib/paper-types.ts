import type { QuestionLanguage, QuestionStatus, QuestionType } from "@prisma/client";
import {
  parseQuestionPayload,
  type QuestionDraft,
  type QuestionPayload,
  type TableCell,
} from "@/lib/questions";

export type PaperQuestionSnapshot = {
  questionId: string;
  type: QuestionType;
  language: QuestionLanguage;
  marks: number | null;
  payload: QuestionPayload;
  /** Registry key of the question's type, e.g. `srijonshil`. */
  questionTypeKey: string | null;
  /** The imported Bengali type name when the registry has no link. */
  sourceType: string | null;
  fingerprint: string | null;
  source: string | null;
  version: number;
  classId: string;
  subjectId: string;
  classSubjectId: string;
  chapterId: string | null;
  lessonId: string | null;
  institutionId: string | null;
  createdById: string | null;
  capturedAt: string;
  /** Set when this copy was edited inside a paper; the library row is untouched. */
  editedInPaper?: boolean;
};

/** An unsanitised edit made in the builder; the server re-validates it. */
export type PaperItemEdit = {
  language: QuestionLanguage;
  draft: QuestionDraft;
};

export type PaperBuilderItem = {
  questionId: string;
  marks: number;
  snapshot: PaperQuestionSnapshot;
  edit?: PaperItemEdit;
};

export type PaperSectionSettings = {
  /** Answer any N questions; null or absent means every question counts. */
  choose?: number | null;
  /** A line printed under the group heading. */
  instruction?: string;
  /** Hide the group heading on preview and print. */
  hideTitle?: boolean;
  /** Hide the mark printed beside each question of the group. */
  hideMarks?: boolean;
  /** Restart question numbering from 1 for this group. */
  resetNumbering?: boolean;
  /**
   * "grouped" prints the group as one numbered question with (a), (b) … sub
   * questions and a single marks formula; absent means "list".
   */
  display?: "list" | "grouped" | "inline";
  /** Part dividers: false prints the title without the black banner. */
  partBackground?: boolean;
  /** Part dividers: false prints the title in normal weight instead of bold. */
  partBold?: boolean;
  /** Part dividers: how the title sits inside the banner. */
  partAlign?: "left" | "center" | "right";
  /**
   * Part dividers: the question the banner prints before, letting a part sit
   * among the questions of a group. Absent means the part is its own block.
   */
  anchorQuestionId?: string;
};

export type PaperSectionTitle = { key: string; title: string } &
  PaperSectionSettings;

/** A saved type group: its stable key, the teacher's title (may be empty) and
 * the type's names captured at save time. */
export type PaperGroupSection = PaperSectionTitle & {
  label: string;
  labelBn: string;
};

export type PaperAutosavePayload = {
  title: string;
  setName: string;
  setNameBn: string;
  instructions: string;
  durationMin: number | null;
  items: { questionId: string; marks: number; edit?: PaperItemEdit }[];
  /** Type groups in display order. */
  sections?: PaperSectionTitle[];
};

export type PaperAutosaveResult =
  | {
      ok: true;
      savedAt: string;
      count: number;
      totalMarks: number;
      duplicateQuestionIds: string[];
    }
  | { ok: false; error: string };

export type PaperQuestionSearchItem = {
  id: string;
  type: QuestionType;
  language: QuestionLanguage;
  marks: number | null;
  status: QuestionStatus;
  payload: QuestionPayload;
  institutionId: string | null;
  createdById: string | null;
  fingerprint: string | null;
  source: string | null;
  version: number;
  classId: string;
  subjectId: string;
  classSubjectId: string;
  chapterId: string | null;
  lessonId: string | null;
  lessonTitle: string | null;
  chapterTitle: string | null;
  updatedAt: string;
  excerpt: string;
  /** The imported Bengali type name (মেডহাবি), when the row came from there. */
  sourceType: string | null;
  questionTypeKey: string | null;
  isBoardQuestion?: boolean;
  boardName?: string | null;
  boardYear?: number | null;
  examLevel?: string | null;
  hasMedia: boolean;
};

export type PaperQuestionSearchResponse = {
  items: PaperQuestionSearchItem[];
  nextCursor: string | null;
};

export type PaperVersionMeta = {
  id: string;
  version: number;
  reason: string | null;
  createdAt: string;
  createdByName: string | null;
  itemCount: number;
  totalMarks: number;
};

export type PaperVersionSnapshot = {
  paper: {
    title: string;
    setName?: string | null;
    setNameBn?: string | null;
    paperType: string;
    className: string;
    classNameBn?: string | null;
    subjectName: string;
    subjectNameBn?: string | null;
    examName: string | null;
    examNameBn?: string | null;
    totalMarks: number;
    durationMin: number | null;
    instructions: string | null;
  };
  items: PaperBuilderItem[];
  /** Groups as they stood when the version was cut; old versions have none. */
  sections?: PaperGroupSection[];
  savedAt: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown) {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asLanguage(value: unknown): QuestionLanguage {
  return value === "EN" || value === "MIXED" ? value : "BN";
}

export function parsePaperSnapshot(value: unknown): PaperQuestionSnapshot | null {
  const record = asRecord(value);
  if (!record) return null;
  const questionId = asString(record.questionId);
  const type =
    record.type === "MCQ" || record.type === "CQ" || record.type === "GROUP"
      ? record.type
      : null;
  const payload = parseQuestionPayload(record.payload);
  const classId = asString(record.classId);
  const subjectId = asString(record.subjectId);
  const classSubjectId = asString(record.classSubjectId);
  if (!questionId || !type || !payload || !classId || !subjectId || !classSubjectId) {
    return null;
  }
  return {
    questionId,
    type,
    language: asLanguage(record.language),
    marks: asNumber(record.marks),
    payload,
    questionTypeKey: asString(record.questionTypeKey),
    sourceType: asString(record.sourceType),
    fingerprint: asString(record.fingerprint),
    source: asString(record.source),
    version: asNumber(record.version) ?? 1,
    classId,
    subjectId,
    classSubjectId,
    chapterId: asString(record.chapterId),
    lessonId: asString(record.lessonId),
    institutionId: asString(record.institutionId),
    createdById: asString(record.createdById),
    capturedAt: asString(record.capturedAt) ?? new Date(0).toISOString(),
    editedInPaper: record.editedInPaper === true ? true : undefined,
  };
}

function stringList(value: unknown) {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/**
 * Defensive parse of an edit submitted from the builder. It only guarantees the
 * shape: `validateQuestionDraft` remains the sanitiser and the source of truth.
 */
export function parseEditDraft(value: unknown): PaperItemEdit | null {
  const record = asRecord(value);
  const draft = asRecord(record?.draft);
  if (!record || !draft) return null;
  const type = draft.type === "MCQ" || draft.type === "CQ" ? draft.type : null;
  if (!type) return null;
  const language = asLanguage(record.language);
  const parts: QuestionDraft["parts"] = Array.isArray(draft.parts)
    ? draft.parts.flatMap((entry) => {
        const part = asRecord(entry);
        if (!part) return [];
        return [
          {
            key: typeof part.key === "string" ? part.key : "",
            text: typeof part.text === "string" ? part.text : "",
            marks: asNumber(part.marks) ?? 1,
            answer: typeof part.answer === "string" ? part.answer : "",
            kind: part.kind === "mcq" ? ("mcq" as const) : ("text" as const),
            options: stringList(part.options),
            correctIndex: asNumber(part.correctIndex) ?? -1,
          },
        ];
      })
    : [];
  return {
    language,
    draft: {
      type,
      language,
      stem: typeof draft.stem === "string" ? draft.stem : "",
      options: stringList(draft.options),
      correctIndex: asNumber(draft.correctIndex) ?? -1,
      explanation: typeof draft.explanation === "string" ? draft.explanation : "",
      parts,
      marks: asNumber(draft.marks),
      source: typeof draft.source === "string" ? draft.source : "",
      passage: typeof draft.passage === "string" ? draft.passage : undefined,
      gapAnswers: Array.isArray(draft.gapAnswers)
        ? stringList(draft.gapAnswers)
        : undefined,
      tableCompletion: parseTableCompletion(draft.tableCompletion),
      matchingColumns: parseMatchingColumns(draft.matchingColumns),
      sentenceOrder: parseSentenceOrder(draft.sentenceOrder),
      questionTypeKey:
        typeof draft.questionTypeKey === "string"
          ? draft.questionTypeKey
          : undefined,
    },
  };
}

/** A matching grid as the builder submitted it; validation still sanitises it. */
function parseMatchingColumns(
  value: unknown,
): QuestionDraft["matchingColumns"] {
  const record = asRecord(value);
  if (!record || !Array.isArray(record.rows)) return undefined;
  const rows = record.rows.flatMap((row) =>
    Array.isArray(row) ? [stringList(row)] : [],
  );
  return rows.length ? { rows } : undefined;
}

/** A table-completion grid as the builder submitted it. */
function parseTableCompletion(
  value: unknown,
): QuestionDraft["tableCompletion"] {
  const record = asRecord(value);
  if (!record) return undefined;
  const caption =
    typeof record.caption === "string" ? record.caption : undefined;
  const readRows = (value: unknown) =>
    Array.isArray(value)
      ? value.flatMap((row) =>
          Array.isArray(row)
            ? [
                row.map((cell): TableCell => {
                  const entry = asRecord(cell);
                  const colSpan = asNumber(entry?.colSpan);
                  return {
                    text: typeof entry?.text === "string" ? entry.text : "",
                    ...(entry?.gap === true ? { gap: true } : {}),
                    ...(colSpan !== null &&
                    colSpan !== undefined &&
                    colSpan > 1
                      ? { colSpan }
                      : {}),
                  };
                }),
              ]
            : [],
        )
      : [];
  const topRows = readRows(record.topRows);
  return {
    ...(caption !== undefined ? { caption } : {}),
    columns: stringList(record.columns),
    ...(topRows.length ? { topRows } : {}),
    rows: readRows(record.rows),
  };
}

/** Story sentences as the builder submitted them. */
function parseSentenceOrder(
  value: unknown,
): QuestionDraft["sentenceOrder"] {
  const record = asRecord(value);
  if (!record) return undefined;
  return {
    sentences: stringList(record.sentences),
    positions: Array.isArray(record.positions)
      ? record.positions.filter(
          (position): position is number => typeof position === "number",
        )
      : [],
  };
}

export function parseBuilderItems(value: unknown): PaperBuilderItem[] {
  if (!Array.isArray(value)) return [];
  const items: PaperBuilderItem[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    if (!record) continue;
    const questionId = asString(record.questionId);
    const snapshot = parsePaperSnapshot(record.snapshot);
    if (!questionId || !snapshot) continue;
    items.push({ questionId, marks: asNumber(record.marks) ?? 1, snapshot });
  }
  return items;
}

/** Reads the optional group controls from a section row or version snapshot. */
export function parseSectionSettings(value: unknown): PaperSectionSettings {
  const record = asRecord(value);
  if (!record) return {};
  const settings: PaperSectionSettings = {};
  const choose = asNumber(record.choose);
  if (choose != null && choose >= 1) settings.choose = Math.floor(choose);
  const instruction = asString(record.instruction)?.trim();
  if (instruction) settings.instruction = instruction.slice(0, 400);
  if (record.hideTitle === true) settings.hideTitle = true;
  if (record.hideMarks === true) settings.hideMarks = true;
  if (record.resetNumbering === true) settings.resetNumbering = true;
  if (record.display === "grouped" || record.display === "inline") settings.display = record.display;
  if (record.partBackground === false) settings.partBackground = false;
  if (record.partBackground === true) settings.partBackground = true;
  if (record.partBold === false) settings.partBold = false;
  if (record.partBold === true) settings.partBold = true;
  if (
    record.partAlign === "left" ||
    record.partAlign === "center" ||
    record.partAlign === "right"
  ) {
    settings.partAlign = record.partAlign;
  }
  const anchor = asString(record.anchorQuestionId)?.trim();
  if (anchor && anchor.length <= 80) settings.anchorQuestionId = anchor;
  return settings;
}

/** Builds the saved group list from `PaperSection` rows. */
export function parsePaperSectionRows(
  rows: readonly { title: string; payload: unknown }[],
): PaperSectionTitle[] {
  const sections: PaperSectionTitle[] = [];
  for (const row of rows) {
    const record = asRecord(row.payload);
    const key = asString(record?.typeKey)?.trim();
    if (!key) continue;
    sections.push({ key, title: row.title, ...parseSectionSettings(record) });
  }
  return sections;
}

/** Missing sections stay undefined so old version snapshots render flat. */
export function parseGroupSections(value: unknown): PaperGroupSection[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const sections: PaperGroupSection[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const record = asRecord(entry);
    if (!record) continue;
    const key = asString(record.key)?.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const label = asString(record.label)?.trim() || key;
    sections.push({
      key,
      title: asString(record.title) ?? "",
      label,
      labelBn: asString(record.labelBn)?.trim() || label,
      ...parseSectionSettings(record),
    });
  }
  return sections;
}

export function parseVersionSnapshot(value: unknown): PaperVersionSnapshot | null {
  const record = asRecord(value);
  if (!record) return null;
  const paper = asRecord(record.paper);
  if (!paper) return null;
  const title = asString(paper.title);
  if (!title) return null;
  return {
    paper: {
      title,
      setName: asString(paper.setName),
      setNameBn: asString(paper.setNameBn),
      paperType: asString(paper.paperType) ?? "CQ",
      className: asString(paper.className) ?? "",
      classNameBn: asString(paper.classNameBn),
      subjectName: asString(paper.subjectName) ?? "",
      subjectNameBn: asString(paper.subjectNameBn),
      examName: asString(paper.examName),
      examNameBn: asString(paper.examNameBn),
      totalMarks: asNumber(paper.totalMarks) ?? 0,
      durationMin: asNumber(paper.durationMin),
      instructions: asString(paper.instructions),
    },
    items: parseBuilderItems(record.items),
    sections: parseGroupSections(record.sections),
    savedAt: asString(record.savedAt) ?? new Date(0).toISOString(),
  };
}
