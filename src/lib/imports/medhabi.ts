import {
  escapeText,
  type CqPart,
  type CqPayload,
  type McqPayload,
  type QuestionDifficultyValue,
} from "@/lib/questions";

export type MedhabiOption = { text?: string | null; isCorrect?: boolean };

export type MedhabiQuestion = {
  id: string;
  chapterId: string | null;
  questionText: string | null;
  answerText: string | null;
  explanationText: string | null;
  options: MedhabiOption[] | null;
  questionType: string;
  questionLevel: string | null;
  mcqSolutionIndex: number | null;
  marks: number | null;
  hasImage: boolean;
  boardsText?: string | null;
  examYear?: number | string | null;
  sourceType?: string | null;
  subSourceName?: string | null;
};

export type MedhabiChapter = {
  id: string;
  name: string;
  subjectId: string;
  totalQuestions: number;
  scraped: boolean;
};

export type ConversionOptions = {
  includeImageQuestions?: boolean;
  /** Written/one-line source types become one-part CQ. */
  writtenAsCq?: boolean;
};

export type ConvertedQuestion = {
  sourceId: string;
  kind: "MCQ" | "CQ";
  payload: McqPayload | CqPayload;
  marks: number;
  language: "BN";
  difficulty: QuestionDifficultyValue | null;
  source: string | null;
  /** Included image questions stay out of paper pickers. */
  unlisted: boolean;
  chapterSourceId: string | null;
  /** The raw `questionType` value, e.g. ছোট লিখিত/সংক্ষিপ্ত প্রশ্ন. */
  sourceType: string;
  fallbackType: boolean;
};

export type ConversionSkipReason =
  | "image"
  | "malformed"
  | "empty"
  | "unsupported-type";

export type ConversionResult =
  | { ok: true; question: ConvertedQuestion }
  | { ok: false; reason: ConversionSkipReason; detail: string };

const BENGALI_PART_LETTERS = "কখগঘঙচছজঝঞ";

const PART_MARKER = new RegExp(
  `(?:^|\\n)[ \\t]*(?:\\(([${BENGALI_PART_LETTERS}])\\)|([${BENGALI_PART_LETTERS}])[.)।:\\-])[ \\t]*`,
  "g",
);

const SUPERSCRIPT: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
  "=": "⁼",
  "(": "⁽",
  ")": "⁾",
  n: "ⁿ",
  i: "ⁱ",
};

const SUBSCRIPT: Record<string, string> = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  "+": "₊",
  "-": "₋",
  "=": "₌",
  "(": "₍",
  ")": "₎",
  a: "ₐ",
  e: "ₑ",
  h: "ₕ",
  i: "ᵢ",
  j: "ⱼ",
  k: "ₖ",
  l: "ₗ",
  m: "ₘ",
  n: "ₙ",
  o: "ₒ",
  p: "ₚ",
  r: "ᵣ",
  s: "ₛ",
  t: "ₜ",
  u: "ᵤ",
  v: "ᵥ",
  x: "ₓ",
};

const LATEX_SYMBOLS: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  varepsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  vartheta: "ϑ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  omicron: "ο",
  pi: "π",
  rho: "ρ",
  sigma: "σ",
  tau: "τ",
  upsilon: "υ",
  phi: "φ",
  varphi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Upsilon: "Υ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
  times: "×",
  cdot: "·",
  div: "÷",
  pm: "±",
  mp: "∓",
  leq: "≤",
  le: "≤",
  geq: "≥",
  ge: "≥",
  neq: "≠",
  ne: "≠",
  approx: "≈",
  equiv: "≡",
  sim: "∼",
  simeq: "≃",
  propto: "∝",
  infty: "∞",
  partial: "∂",
  nabla: "∇",
  sum: "Σ",
  prod: "∏",
  int: "∫",
  oint: "∮",
  therefore: "∴",
  because: "∵",
  angle: "∠",
  measuredangle: "∡",
  triangle: "△",
  square: "□",
  parallel: "∥",
  nparallel: "∦",
  perp: "⊥",
  circ: "°",
  degree: "°",
  prime: "′",
  rightarrow: "→",
  to: "→",
  longrightarrow: "⟶",
  leftarrow: "←",
  gets: "←",
  longleftarrow: "⟵",
  leftrightarrow: "↔",
  Rightarrow: "⇒",
  Leftarrow: "⇐",
  Leftrightarrow: "⇔",
  rightleftharpoons: "⇌",
  uparrow: "↑",
  downarrow: "↓",
  mapsto: "↦",
  ldots: "…",
  cdots: "⋯",
  dots: "…",
  quad: " ",
  qquad: "  ",
  sin: "sin",
  cos: "cos",
  tan: "tan",
  cot: "cot",
  sec: "sec",
  csc: "csc",
  log: "log",
  ln: "ln",
  lim: "lim",
  max: "max",
  min: "min",
  gcd: "gcd",
  lcm: "lcm",
  mod: "mod",
  left: "",
  right: "",
  displaystyle: "",
  textstyle: "",
  scriptstyle: "",
  limits: "",
  nolimits: "",
  hline: "\n",
  "%": "%",
  "&": "&",
  $: "$",
  "#": "#",
  _: "_",
};

/** Draft.js JSON is stored in `questionText` for picture-bearing questions. */
export function flattenDraftBlocks(value: string): {
  text: string;
  hasAtomic: boolean;
} {
  const trimmed = value.trimStart();
  if (!trimmed.startsWith("{")) return { text: value, hasAtomic: false };
  try {
    const parsed = JSON.parse(trimmed) as {
      blocks?: { type?: string; text?: string }[];
    };
    if (!Array.isArray(parsed.blocks)) return { text: value, hasAtomic: false };
    let hasAtomic = false;
    const lines: string[] = [];
    for (const block of parsed.blocks) {
      if (block.type === "atomic") {
        hasAtomic = true;
        continue;
      }
      if (typeof block.text === "string") lines.push(block.text);
    }
    return { text: lines.join("\n"), hasAtomic };
  } catch {
    return { text: value, hasAtomic: false };
  }
}

function mapScript(
  value: string,
  table: Record<string, string>,
  brackets: [string, string],
) {
  const chars = [...value].map((char) => {
    const code = char.charCodeAt(0);
    return code >= 0x09e6 && code <= 0x09ef
      ? String(code - 0x09e6)
      : char;
  });
  const mapped = chars.map((char) => table[char]).join("");
  if (mapped.length === chars.length) return mapped;
  return `${brackets[0]}${value}${brackets[1]}`;
}

function replaceFractions(input: string) {
  let output = input;
  for (let pass = 0; pass < 6; pass += 1) {
    const next = output.replace(
      /\\(?:d|t)?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g,
      "($1)/($2)",
    );
    if (next === output) break;
    output = next;
  }
  return output;
}

/**
 * Converts the LaTeX the medhabi bank uses into readable plain text. There is
 * no math renderer in the app, so this keeps fractions, roots, Greek letters
 * and superscripts legible instead of printing backslashes.
 */
export function latexToText(input: string): string {
  if (!input) return "";
  let value = input.replace(/\r\n?/g, "\n");

  value = value.replace(/\$\$?/g, "");

  value = value.replace(
    /\\begin\{(?:array|tabular|aligned|matrix|pmatrix|bmatrix|vmatrix|cases)\}(?:\{[^{}]*\})?/g,
    "",
  );
  value = value.replace(/\\end\{[a-zA-Z*]+\}/g, "");

  value = value.replace(/\\(?:text|mathrm|operatorname|mathbf|mathit|textbf|textrm)\s*\{([^{}]*)\}/g, "$1");
  value = value.replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, (_match, index: string, body: string) => {
    return `${mapScript(index, SUPERSCRIPT, ["⁽", "⁾"])}√(${body})`;
  });
  value = value.replace(/\\sqrt\s*\{([^{}]*)\}/g, "√($1)");
  value = replaceFractions(value);

  value = value.replace(/\^\{?\\circ\}?/g, "°");
  value = value.replace(/\^\{([^{}]*)\}/g, (_match, body: string) =>
    mapScript(body, SUPERSCRIPT, ["⁽", "⁾"]),
  );
  value = value.replace(/\^(\S)/g, (_match, body: string) => {
    if (/[0-9+\-=ni()]/.test(body)) return mapScript(body, SUPERSCRIPT, ["⁽", "⁾"]);
    return `^${body}`;
  });
  value = value.replace(/_\{([^{}]*)\}/g, (_match, body: string) =>
    mapScript(body, SUBSCRIPT, ["₍", "₎"]),
  );
  value = value.replace(/_(\S)/g, (_match, body: string) => {
    if (/[0-9+\-=aehijklmnoprstuvx()]/.test(body)) {
      return mapScript(body, SUBSCRIPT, ["₍", "₎"]);
    }
    return `_${body}`;
  });

  value = value.replace(/\\xrightarrow\s*\{([^{}]*)\}/g, "→($1)");
  value = value.replace(/\\xleftarrow\s*\{([^{}]*)\}/g, "←($1)");
  value = value.replace(/\\(?:overline|bar)\s*\{([^{}]*)\}/g, (_match, body: string) =>
    [...body].map((char) => `${char}̄`).join(""),
  );
  value = value.replace(/\\vec\s*\{([^{}]*)\}/g, (_match, body: string) =>
    [...body].map((char) => `${char}⃗`).join(""),
  );
  value = value.replace(/\\hat\s*\{([^{}]*)\}/g, (_match, body: string) =>
    [...body].map((char) => `${char}̂`).join(""),
  );
  value = value.replace(/\\boxed\s*\{([^{}]*)\}/g, "[$1]");
  value = value.replace(/\\underset\s*\{[^{}]*\}\s*\{([^{}]*)\}/g, "$1");
  value = value.replace(/\\underbrace\s*\{([^{}]*)\}/g, "$1");
  value = value.replace(/\\overbrace\s*\{([^{}]*)\}/g, "$1");
  value = value.replace(/\\substack\s*\{([^{}]*)\}/g, "$1");

  value = value.replace(/\\([a-zA-Z]+)/g, (match, name: string) => {
    const symbol = LATEX_SYMBOLS[name];
    return symbol !== undefined ? symbol : name;
  });

  value = value.replace(/\\([%&$#_{}])/g, "$1");
  value = value.replace(/\\\\/g, "\n");
  value = value.replace(/&/g, " | ");
  value = value.replace(/[{}]/g, "");

  return value
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function medhabiText(value: string | null | undefined): {
  text: string;
  hasAtomic: boolean;
} {
  if (!value) return { text: "", hasAtomic: false };
  const flattened = flattenDraftBlocks(value);
  return {
    text: latexToText(flattened.text),
    hasAtomic: flattened.hasAtomic,
  };
}

export function textToHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "";
  return normalized
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeText(paragraph).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

type PartSegment = { label: string; text: string };

function splitByMarkers(value: string): {
  stem: string;
  parts: PartSegment[];
} {
  const marks: { label: string; start: number; contentStart: number }[] = [];
  const pattern = new RegExp(PART_MARKER.source, "g");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(value)) !== null) {
    const label = match[1] ?? match[2] ?? "";
    if (!label) continue;
    const start = match.index + (match[0].startsWith("\n") ? 1 : 0);
    marks.push({ label, start, contentStart: pattern.lastIndex });
  }
  if (marks.length === 0) return { stem: value.trim(), parts: [] };

  const stem = value.slice(0, marks[0].start).trim();
  const parts = marks.map((mark, index) => {
    const end = index + 1 < marks.length ? marks[index + 1].start : value.length;
    return {
      label: mark.label,
      text: value.slice(mark.contentStart, end).trim(),
    };
  });
  return { stem, parts };
}

export function splitCqParts(value: string): {
  stem: string;
  parts: PartSegment[];
} {
  return splitByMarkers(value);
}

const STANDARD_PART_MARKS: Record<number, number[]> = {
  1: [1],
  2: [1, 2],
  3: [1, 2, 3],
  4: [1, 2, 3, 4],
};

export function partMarks(count: number, itemMarks: number | null): number[] {
  const standard = STANDARD_PART_MARKS[count];
  const total = itemMarks && itemMarks > 0 ? itemMarks : null;
  if (standard) {
    const sum = standard.reduce((value, mark) => value + mark, 0);
    if (total === null || total <= 1 || Math.abs(total - sum) < 0.01) {
      return [...standard];
    }
  }
  if (total === null) return Array.from({ length: count }, () => 1);
  const each = Math.round((total / count) * 2) / 2;
  return Array.from({ length: count }, () => Math.max(each, 0.5));
}

export function mapSourceType(
  label: string,
  shape: string | undefined,
  hasOptions: boolean,
  writtenAsCq: boolean,
): { kind: "MCQ" | "CQ"; fallback: boolean } | null {
  const compact = label.replace(/\s+/g, "");
  if (compact.includes("বহুনির্বাচন")) return { kind: "MCQ", fallback: false };
  if (compact.includes("সৃজনশীল")) return { kind: "CQ", fallback: false };
  if (shape === "mcq") return { kind: "MCQ", fallback: true };
  if (shape === "cq") return { kind: "CQ", fallback: true };
  if (hasOptions) return { kind: "MCQ", fallback: true };
  return writtenAsCq ? { kind: "CQ", fallback: true } : null;
}

function difficultyOf(value: string | null): QuestionDifficultyValue | null {
  if (!value) return null;
  const normalized = value.normalize("NFKC").toLowerCase();
  if (normalized.includes("easy") || normalized.includes("সহজ")) return "EASY";
  if (
    normalized.includes("medium") ||
    normalized.includes("মধ্যম") ||
    normalized.includes("মাঝারি")
  ) {
    return "MEDIUM";
  }
  if (normalized.includes("hard") || normalized.includes("কঠিন")) return "HARD";
  return null;
}

function provenance(item: MedhabiQuestion): string | null {
  const pieces = ["Medhabi"];
  const board = item.boardsText?.trim();
  const subSource = item.subSourceName?.trim();
  const year = item.examYear ? String(item.examYear).trim() : "";
  if (board) pieces.push(board);
  else if (subSource) pieces.push(subSource);
  else if (item.sourceType?.trim()) pieces.push(item.sourceType.trim());
  if (year) pieces.push(year);
  const value = pieces.join(" · ");
  return value.length > 200 ? `${value.slice(0, 199)}…` : value;
}

function cleanOptions(options: MedhabiOption[] | null): string[] {
  if (!Array.isArray(options)) return [];
  return options.map((option) => medhabiText(option.text).text.trim());
}

function correctIndexFor(
  options: MedhabiOption[] | null,
  cleanedLength: number,
  solutionIndex: number | null,
): number {
  if (Array.isArray(options)) {
    const index = options.findIndex((option) => option.isCorrect === true);
    if (index >= 0 && index < cleanedLength) return index;
  }
  if (
    typeof solutionIndex === "number" &&
    Number.isInteger(solutionIndex) &&
    solutionIndex >= 0 &&
    solutionIndex < cleanedLength
  ) {
    return solutionIndex;
  }
  return -1;
}

export function convertMedhabiQuestion(
  item: MedhabiQuestion,
  shape: string | undefined,
  options: ConversionOptions = {},
): ConversionResult {
  const writtenAsCq = options.writtenAsCq !== false;
  const rawOptions = Array.isArray(item.options) ? item.options : [];
  const mapped = mapSourceType(
    item.questionType ?? "",
    shape,
    rawOptions.length >= 2,
    writtenAsCq,
  );
  if (!mapped) {
    return {
      ok: false,
      reason: "unsupported-type",
      detail: item.questionType,
    };
  }

  const question = medhabiText(item.questionText);
  const image = item.hasImage || question.hasAtomic;
  if (image && !options.includeImageQuestions) {
    return { ok: false, reason: "image", detail: "hasImage" };
  }
  if (!question.text) {
    return { ok: false, reason: "empty", detail: "no question text" };
  }

  const chapterSourceId = item.chapterId ?? null;

  if (mapped.kind === "MCQ") {
    const cleaned = cleanOptions(item.options);
    const usable = cleaned.filter((option) => option.length > 0);
    if (usable.length < 2) {
      return {
        ok: false,
        reason: "malformed",
        detail: `MCQ with ${usable.length} usable option(s)`,
      };
    }
    const payload: McqPayload = {
      stem: textToHtml(question.text),
      options: cleaned.map((option) => textToHtml(option)),
      correctIndex: correctIndexFor(
        item.options,
        cleaned.length,
        item.mcqSolutionIndex,
      ),
    };
    const explanation = medhabiText(item.explanationText).text;
    if (explanation) payload.explanation = textToHtml(explanation);
    return {
      ok: true,
      question: {
        sourceId: item.id,
        kind: "MCQ",
        payload,
        marks: item.marks && item.marks > 0 ? item.marks : 1,
        language: "BN",
        difficulty: difficultyOf(item.questionLevel),
        source: provenance(item),
        unlisted: image,
        chapterSourceId,
        sourceType: item.questionType,
        fallbackType: mapped.fallback,
      },
    };
  }

  const split = splitCqParts(question.text);
  const segments =
    split.parts.length > 0
      ? split.parts
      : [{ label: "ক", text: question.text }];
  const usable = segments.filter((part) => part.text.trim().length > 0);
  if (usable.length === 0) {
    return {
      ok: false,
      reason: "malformed",
      detail: "CQ with no usable part",
    };
  }

  const marks = partMarks(usable.length, item.marks);
  const answerSplit = splitCqParts(medhabiText(item.answerText).text);
  const answerByLabel = new Map(
    answerSplit.parts.map((part) => [part.label, part.text]),
  );
  const answersByIndex =
    answerSplit.parts.length === usable.length
      ? answerSplit.parts.map((part) => part.text)
      : [];
  const wholeAnswer =
    answerSplit.parts.length === 0 ? answerSplit.stem.trim() : "";

  const parts: CqPart[] = usable.map((part, index) => {
    const answer =
      (answerByLabel.has(part.label)
        ? answerByLabel.get(part.label)
        : answersByIndex[index] ?? (usable.length === 1 ? wholeAnswer : "")
      )?.trim() ?? "";
    return {
      key: String.fromCharCode(97 + index),
      text: textToHtml(part.text),
      marks: marks[index] ?? 1,
      ...(answer ? { answer: textToHtml(answer) } : {}),
    };
  });

  const stem = split.parts.length > 0 ? textToHtml(split.stem) : "";
  const payload: CqPayload = { stem, parts };

  return {
    ok: true,
    question: {
      sourceId: item.id,
      kind: "CQ",
      payload,
      marks: parts.reduce((sum, part) => sum + part.marks, 0),
      language: "BN",
      difficulty: difficultyOf(item.questionLevel),
      source: provenance(item),
      unlisted: image,
      chapterSourceId,
      sourceType: item.questionType,
      fallbackType: mapped.fallback,
    },
  };
}
