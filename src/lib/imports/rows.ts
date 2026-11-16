import {
  validateQuestionDraft,
  type QuestionDraft,
  type QuestionLanguageValue,
  type QuestionTypeValue,
} from "@/lib/questions";

export type TaxonomyIndex = {
  classes: {
    id: string;
    keys: string[];
    subjects: {
      classSubjectId: string;
      subjectId: string;
      /** The class that owns the link; an alias class reads its subjects through this. */
      classId: string;
      keys: string[];
      chapters: {
        id: string;
        keys: string[];
        lessons: { id: string; keys: string[] }[];
      }[];
    }[];
  }[];
};

export type ResolvedPlacement = {
  classId: string;
  classSubjectId: string;
  subjectId: string;
  chapterId: string | null;
  lessonId: string | null;
};

export type DraftResult =
  | { ok: true; draft: QuestionDraft; preview: string }
  | { ok: false; error: string };

export function nameKeys(...values: (string | null | undefined)[]) {
  const keys = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    const normalized = value
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "");
    if (normalized) keys.add(normalized);
    const withoutClass = normalized.replace(/^class/, "");
    if (withoutClass && withoutClass !== normalized) keys.add(withoutClass);
    const withoutGrade = normalized.replace(/^grade/, "");
    if (withoutGrade && withoutGrade !== normalized) keys.add(withoutGrade);
  }
  return Array.from(keys);
}

const HEADER_ALIASES: Record<string, string> = {
  type: "type",
  questiontype: "type",
  stem: "stem",
  question: "stem",
  questiontext: "stem",
  questionbody: "stem",
  text: "stem",
  class: "class",
  classname: "class",
  grade: "class",
  subject: "subject",
  subjectname: "subject",
  chapter: "chapter",
  chaptername: "chapter",
  lesson: "lesson",
  lessonname: "lesson",
  language: "language",
  lang: "language",
  optiona: "option_a",
  option1: "option_a",
  opta: "option_a",
  optionb: "option_b",
  option2: "option_b",
  optb: "option_b",
  optionc: "option_c",
  option3: "option_c",
  optc: "option_c",
  optiond: "option_d",
  option4: "option_d",
  optd: "option_d",
  correct: "correct",
  correctanswer: "correct",
  correctoption: "correct",
  correctindex: "correct",
  answer: "correct",
  answerkey: "correct",
  explanation: "explanation",
  reason: "explanation",
  note: "explanation",
  marks: "marks",
  mark: "marks",
  questionmarks: "marks",
  source: "source",
  reference: "source",
  book: "source",
  bookname: "source",
};

const PART_LETTERS = ["a", "b", "c", "d", "e", "f"] as const;

for (const letter of PART_LETTERS) {
  HEADER_ALIASES[`part${letter}`] = `part_${letter}`;
  HEADER_ALIASES[`part${letter}marks`] = `part_${letter}_marks`;
  HEADER_ALIASES[`part${letter}answer`] = `part_${letter}_answer`;
}

function normalizeHeader(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function mapHeaders(headers: string[]) {
  return headers.map((header) => HEADER_ALIASES[normalizeHeader(header)] ?? null);
}

export type MappedRow = Record<string, string>;

export function mapRow(cells: string[], fields: (string | null)[]): MappedRow {
  const row: MappedRow = {};
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (!field) continue;
    row[field] = (cells[index] ?? "").trim();
  }
  return row;
}

function findByName<T extends { keys: string[] }>(items: T[], value: string) {
  const key = nameKeys(value)[0];
  if (!key) return null;
  return items.find((item) => item.keys.includes(key)) ?? null;
}

function parseLanguage(value: string): QuestionLanguageValue {
  const key = normalizeHeader(value);
  if (["en", "eng", "english"].includes(key)) return "EN";
  if (["mixed", "both"].includes(key)) return "MIXED";
  return "BN";
}

function parseType(row: MappedRow): QuestionTypeValue {
  const key = normalizeHeader(row.type ?? "");
  if (["cq", "creative", "short", "shortquestion", "সৃজনশীল"].includes(key)) return "CQ";
  if (["mcq", "objective", "multiplechoice", "বহুনির্বাচনি"].includes(key)) return "MCQ";
  const hasOptions = ["option_a", "option_b", "option_c", "option_d"].some(
    (field) => (row[field] ?? "").length > 0,
  );
  return hasOptions ? "MCQ" : "CQ";
}

function parseCorrectIndex(value: string, options: string[]) {
  const text = value.trim();
  if (!text) return -1;

  const letters = ["a", "b", "c", "d"];
  const letter = letters.indexOf(text.toLowerCase());
  if (letter >= 0) return letter;

  const numeric = Number.parseInt(text, 10);
  if (Number.isInteger(numeric) && numeric >= 1 && numeric <= options.length) {
    return numeric - 1;
  }

  const key = text.normalize("NFKC").toLowerCase();
  return options.findIndex((option) => option.normalize("NFKC").toLowerCase() === key);
}

export function resolvePlacement(
  row: MappedRow,
  index: TaxonomyIndex,
): { ok: true; placement: ResolvedPlacement } | { ok: false; error: string } {
  const className = (row.class ?? "").trim();
  const subjectName = (row.subject ?? "").trim();

  if (!className) return { ok: false, error: "The class column is empty." };
  if (!subjectName) return { ok: false, error: "The subject column is empty." };

  const foundClass = findByName(index.classes, className);
  if (!foundClass) return { ok: false, error: `Unknown class "${className}".` };

  const foundSubject = findByName(foundClass.subjects, subjectName);
  if (!foundSubject) {
    return {
      ok: false,
      error: `"${subjectName}" is not taught in ${className}.`,
    };
  }

  let chapterId: string | null = null;
  let lessonId: string | null = null;

  const chapterName = (row.chapter ?? "").trim();
  if (chapterName) {
    const chapter = findByName(foundSubject.chapters, chapterName);
    if (!chapter) {
      return { ok: false, error: `Unknown chapter "${chapterName}".` };
    }
    chapterId = chapter.id;

    const lessonName = (row.lesson ?? "").trim();
    if (lessonName) {
      const lesson = findByName(chapter.lessons, lessonName);
      if (!lesson) return { ok: false, error: `Unknown lesson "${lessonName}".` };
      lessonId = lesson.id;
    }
  } else if ((row.lesson ?? "").trim()) {
    return { ok: false, error: "A lesson needs its chapter in the same row." };
  }

  return {
    ok: true,
    placement: {
      classId: foundSubject.classId,
      classSubjectId: foundSubject.classSubjectId,
      subjectId: foundSubject.subjectId,
      chapterId,
      lessonId,
    },
  };
}

export function draftFromRow(row: MappedRow): DraftResult {
  const type = parseType(row);
  const language = parseLanguage(row.language ?? "");
  const stem = row.stem ?? "";

  if (!stem.trim()) return { ok: false, error: "The question text is empty." };

  const marks = Number.parseFloat(row.marks ?? "");
  const source = (row.source ?? "").slice(0, 200);

  if (type === "MCQ") {
    const options = ["option_a", "option_b", "option_c", "option_d"].map(
      (field) => row[field] ?? "",
    );
    const missing = options.findIndex((option) => !option.trim());
    if (missing >= 0) {
      return {
        ok: false,
        error: `Option ${"ABCD"[missing]} is empty; MCQ rows need all four options.`,
      };
    }

    const correctIndex = parseCorrectIndex(row.correct ?? "", options);
    if (correctIndex < 0) {
      return {
        ok: false,
        error: "Mark the correct option as A, B, C or D in the correct column.",
      };
    }

    const draft: QuestionDraft = {
      type,
      language,
      stem,
      options,
      correctIndex,
      explanation: row.explanation ?? "",
      parts: [],
      marks: Number.isFinite(marks) ? marks : 1,
      source,
    };

    const validation = validateQuestionDraft(draft);
    if (!validation.ok) return { ok: false, error: validation.error };

    return {
      ok: true,
      draft,
      preview: validation.searchText.slice(0, 240),
    };
  }

  const parts = PART_LETTERS.map((letter) => {
    const partMarks = Number.parseFloat(row[`part_${letter}_marks`] ?? "");
    return {
      key: letter,
      text: row[`part_${letter}`] ?? "",
      marks: Number.isFinite(partMarks) && partMarks > 0 ? partMarks : 1,
      answer: row[`part_${letter}_answer`] ?? "",
      kind: "text" as const,
      options: ["", "", "", ""],
      correctIndex: -1,
    };
  }).filter((part) => part.text.trim().length > 0);

  if (parts.length === 0) {
    return {
      ok: false,
      error: "CQ rows need at least one part in part_a, part_b, …",
    };
  }

  const draft: QuestionDraft = {
    type,
    language,
    stem,
    options: [],
    correctIndex: 0,
    explanation: "",
    parts,
    marks: Number.isFinite(marks) ? marks : null,
    source,
  };

  const validation = validateQuestionDraft(draft);
  if (!validation.ok) return { ok: false, error: validation.error };

  return {
    ok: true,
    draft,
    preview: validation.searchText.slice(0, 240),
  };
}
