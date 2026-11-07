import type { QuestionLanguage, QuestionStatus, QuestionType } from "@prisma/client";
import {
  parseQuestionPayload,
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
};

export type PaperBuilderItem = {
  questionId: string;
  marks: number;
  snapshot: PaperQuestionSnapshot;
};

export type PaperAutosavePayload = {
  title: string;
  instructions: string;
  durationMin: number | null;
  items: { questionId: string; marks: number }[];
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
    paperType: string;
    className: string;
    subjectName: string;
    examName: string | null;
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

export function parsePaperSnapshot(value: unknown): PaperQuestionSnapshot | null {
  const record = asRecord(value);
  if (!record) return null;
  const questionId = asString(record.questionId);
  const type = record.type === "MCQ" || record.type === "CQ" ? record.type : null;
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
    language: record.language === "EN" || record.language === "MIXED" ? record.language : "BN",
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
      paperType: asString(paper.paperType) ?? "CQ",
      className: asString(paper.className) ?? "",
      subjectName: asString(paper.subjectName) ?? "",
      examName: asString(paper.examName),
      totalMarks: asNumber(paper.totalMarks) ?? 0,
      durationMin: asNumber(paper.durationMin),
      instructions: asString(paper.instructions),
    },
    items: parseBuilderItems(record.items),
    savedAt: asString(record.savedAt) ?? new Date(0).toISOString(),
  };
}
