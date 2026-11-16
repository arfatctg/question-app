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

export function questionDifficultyLabel(
  value: QuestionDifficultyValue | null | undefined,
) {
  return QUESTION_DIFFICULTIES.find((entry) => entry.value === value)?.label ?? null;
}

export const MCQ_OPTION_KEYS = ["A", "B", "C", "D"] as const;
export const CQ_PART_KEYS = ["a", "b", "c", "d"] as const;
export const CQ_PART_ALPHABET = "abcdefghijklmnopqrstuvwxyz";

/** Bengali letters for CQ parts: (ক), (খ), (গ) … */
export const CQ_PART_LABELS_BN = [
  "ক", "খ", "গ", "ঘ", "ঙ", "চ", "ছ", "জ", "ঝ", "ঞ",
  "ট", "ঠ", "ড", "ঢ", "ণ", "ত", "থ", "দ", "ধ", "ন",
  "প", "ফ", "ব", "ভ", "ম", "য", "র", "ল",
] as const;

export function cqPartKey(index: number) {
  return CQ_PART_ALPHABET[Math.min(Math.max(index, 0), CQ_PART_ALPHABET.length - 1)];
}

export function cqPartLabel(key: string, bengali: boolean) {
  if (!bengali) return key;
  const index = CQ_PART_ALPHABET.indexOf(key.toLowerCase());
  return CQ_PART_LABELS_BN[index] ?? key;
}

export function romanOptionKey(index: number) {
  const keys = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii"];
  return keys[index] ?? String(index + 1);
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

export type McqPayload = {
  stem: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
};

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
};

export type QuestionPayload = McqPayload | CqPayload;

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
    .replace(
      /&(?!(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#x[0-9a-fA-F]{1,6});)/g,
      "&amp;",
    )
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function attribute(raw: string, name: string) {
  const match = new RegExp(
    `\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(raw);
  return match ? (match[2] ?? match[3] ?? match[4] ?? "") : "";
}

/** Only our own uploaded question images, rebuilt from scratch with `src` and `alt`. */
function questionImage(raw: string) {
  const src = attribute(raw, "src");
  if (!IMAGE_SRC.test(src) || src.includes("..")) return "";
  const alt = escapeText(attribute(raw, "alt"))
    .replace(/"/g, "&quot;")
    .slice(0, 200);
  return `<img src="${src}" alt="${alt}">`;
}

/**
 * Keeps a small, attribute-free subset of HTML. Anything else is removed as a
 * tag; its text stays as escaped text. No attributes survive, so event handlers
 * and javascript: URLs cannot be stored.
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
    .replace(/&#(\d{1,7});/g, (_, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 10)),
    )
    .replace(/\s+/g, " ")
    .trim();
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
  return text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;
}

export function isMcqPayload(payload: QuestionPayload): payload is McqPayload {
  return Array.isArray((payload as McqPayload).options);
}

export function isCqPayload(payload: QuestionPayload): payload is CqPayload {
  return Array.isArray((payload as CqPayload).parts);
}

export function parseQuestionPayload(value: unknown): QuestionPayload | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const stem = typeof record.stem === "string" ? record.stem : "";

  if (Array.isArray(record.options)) {
    const options = record.options.filter(
      (option): option is string => typeof option === "string",
    );
    if (options.length < 2) return null;
    const correctIndex =
      typeof record.correctIndex === "number" &&
      Number.isInteger(record.correctIndex) &&
      record.correctIndex >= 0 &&
      record.correctIndex < options.length
        ? record.correctIndex
        : 0;
    return {
      stem,
      options,
      correctIndex,
      explanation:
        typeof record.explanation === "string" ? record.explanation : undefined,
    };
  }

  if (Array.isArray(record.parts)) {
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
        ? entry.options.filter(
            (option): option is string => typeof option === "string",
          )
        : [];
      if (options.length >= 2) {
        parsed.options = options;
        parsed.correctIndex =
          typeof entry.correctIndex === "number" &&
          Number.isInteger(entry.correctIndex) &&
          entry.correctIndex >= 0 &&
          entry.correctIndex < options.length
            ? entry.correctIndex
            : 0;
      }
      return [parsed];
    });
    return { stem, parts };
  }

  return null;
}

export function buildSearchText(type: QuestionTypeValue, payload: QuestionPayload) {
  const pieces: string[] = [stripHtml(payload.stem)];

  if (type === "MCQ" && isMcqPayload(payload)) {
    pieces.push(...payload.options.map((option) => stripHtml(option)));
    if (payload.explanation) pieces.push(stripHtml(payload.explanation));
  } else if (type === "CQ" && isCqPayload(payload)) {
    for (const part of payload.parts) {
      pieces.push(stripHtml(part.text));
      if (part.options) {
        pieces.push(...part.options.map((option) => stripHtml(option)));
      }
    }
  }

  return pieces
    .filter(Boolean)
    .join(" | ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
}

export type QuestionValidation =
  | { ok: true; payload: QuestionPayload; marks: number; searchText: string }
  | { ok: false; error: string };

function cleanText(value: string, label: string, max = 8000) {
  const html = sanitizeRichHtml(typeof value === "string" ? value : "");
  const plain = stripHtml(html);
  if (plain.length < 1) return { ok: false as const, error: `${label} is required.` };
  if (plain.length > max)
    return { ok: false as const, error: `${label} is too long.` };
  return { ok: true as const, html };
}

export function validateQuestionDraft(draft: QuestionDraft): QuestionValidation {
  const stem = cleanText(draft.stem, "Question text", 20000);
  if (!stem.ok) return stem;

  if (draft.type === "MCQ") {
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
      draft.correctIndex < 0 ||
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

    const marks =
      draft.marks !== null && Number.isFinite(draft.marks) && draft.marks > 0
        ? Math.min(draft.marks, 100)
        : 1;
    const payload: McqPayload = {
      stem: stem.html,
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

  const parts: CqPart[] = [];
  let totalMarks = 0;

  for (const rawPart of draft.parts) {
    const key = rawPart.key.trim().toLowerCase();
    if (!/^[a-z]$/.test(key)) continue;
    if (!stripHtml(rawPart.text)) continue;

    const part = cleanText(rawPart.text, `Part (${key})`, 10000);
    if (!part.ok) return part;

    const marks =
      Number.isFinite(rawPart.marks) && rawPart.marks > 0
        ? Math.min(rawPart.marks, 100)
        : 1;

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
        rawPart.correctIndex < 0 ||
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
    const emptyPayload: CqPayload = { stem: stem.html, parts: [] };
    return {
      ok: true,
      payload: emptyPayload,
      marks,
      searchText: buildSearchText("CQ", emptyPayload),
    };
  }

  const payload: CqPayload = { stem: stem.html, parts };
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
  const language: QuestionLanguageValue = ["BN", "EN", "MIXED"].includes(
    languageValue,
  )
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
    correctIndex: index("correctIndex") >= 0 ? index("correctIndex") : 0,
    explanation: text("explanation"),
    parts: Array.from(partKeys)
      .sort()
      .map((key) => ({
        key,
        text: text(`part_${key}`),
        marks: Number.parseFloat(text(`part_${key}_marks`)) || 1,
        answer: text(`part_${key}_answer`),
        kind: text(`part_${key}_kind`) === "mcq" ? "mcq" : "text",
        options: MCQ_OPTION_KEYS.map((_, optionIndex) =>
          text(`part_${key}_option_${optionIndex}`),
        ),
        correctIndex: index(`part_${key}_correctIndex`),
      })),
    marks: Number.isFinite(marks) ? marks : null,
    source: text("source").slice(0, 200),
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
