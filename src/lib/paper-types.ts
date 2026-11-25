import type { QuestionLanguage, QuestionStatus, QuestionType } from "@prisma/client";
import {
  parseQuestionPayload,
  type QuestionDraft,
  type QuestionPayload,
} from "@/lib/questions";

export type PaperQuestionSnapshot = {
  questionId: string;
  type: QuestionType;
  language: QuestionLanguage;
  marks: number | null;
  payload: QuestionPayload;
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

export type PaperAutosavePayload = {
  title: string;
  setName: string;
  setNameBn: string;
  instructions: string;
  durationMin: number | null;
  items: { questionId: string; marks: number; edit?: PaperItemEdit }[];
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
    },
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
    savedAt: asString(record.savedAt) ?? new Date(0).toISOString(),
  };
}
