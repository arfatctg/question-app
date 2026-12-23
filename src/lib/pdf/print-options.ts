export const PRINT_ANSWER_MODES = ["none", "inline", "separate"] as const;
export const PRINT_LOCALES = ["en", "bn"] as const;
export const PRINT_NUMERALS = ["en", "bn"] as const;
export const PRINT_COLUMNS = [1, 2, 3] as const;
export const PRINT_ORIENTATIONS = ["portrait", "landscape"] as const;
export const PRINT_FIT_PAGES_MIN = 1;
export const PRINT_FIT_PAGES_MAX = 20;
export const PRINT_OPTION_STYLES = ["circle", "parens", "paren"] as const;
export const PRINT_TYPES = ["general", "booklet", "divided"] as const;
export const PRINT_PAGES_PER_SHEET = [1, 2, 4] as const;
export const PRINT_PAPER_SIZES = ["A4", "A3", "A5", "Letter", "Legal"] as const;
export const PRINT_MARGINS = ["narrow", "normal", "wide"] as const;
export const PRINT_FONT_SIZE_MIN = 6;
export const PRINT_FONT_SIZE_MAX = 20;
export const PRINT_FONT_SIZE_DEFAULT = 11;

export type PrintAnswerMode = (typeof PRINT_ANSWER_MODES)[number];
export type PrintLocale = (typeof PRINT_LOCALES)[number];
export type PrintNumeralStyle = (typeof PRINT_NUMERALS)[number];
export type PrintColumns = (typeof PRINT_COLUMNS)[number];
export type PrintOrientation = (typeof PRINT_ORIENTATIONS)[number];
export type PrintPageTarget = number;
export type PrintOptionStyle = (typeof PRINT_OPTION_STYLES)[number];
export type PrintType = (typeof PRINT_TYPES)[number];
export type PrintPagesPerSheet = (typeof PRINT_PAGES_PER_SHEET)[number];
export type PrintPaperSize = (typeof PRINT_PAPER_SIZES)[number];
export type PrintMargin = (typeof PRINT_MARGINS)[number];

export type PaperPrintOptions = {
  answers: PrintAnswerMode;
  labels: PrintLocale;
  numerals: PrintNumeralStyle;
  watermark: boolean;
  showLogo: boolean;
  showStudentBox: boolean;
  boldQuestionTitles: boolean;
  columns: PrintColumns;
  answerSheet: boolean;
  orientation: PrintOrientation;
  pages: PrintPageTarget;
  printType: PrintType;
  pagesPerSheet: PrintPagesPerSheet;
  paperSize: PrintPaperSize;
  margin: PrintMargin;
  fontSize: number;
  optionStyle: PrintOptionStyle;
  cuttingGuide: boolean;
};

export const defaultPrintOptions: PaperPrintOptions = {
  answers: "none",
  labels: "en",
  numerals: "en",
  watermark: true,
  showLogo: false,
  showStudentBox: false,
  boldQuestionTitles: false,
  columns: 1,
  answerSheet: false,
  orientation: "portrait",
  pages: 0,
  printType: "general",
  pagesPerSheet: 1,
  paperSize: "A4",
  margin: "normal",
  fontSize: PRINT_FONT_SIZE_DEFAULT,
  optionStyle: "circle",
  cuttingGuide: false,
};

export const PAPER_DIMENSIONS_MM: Record<
  PrintPaperSize,
  { width: number; height: number }
> = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
  A5: { width: 148, height: 210 },
  Letter: { width: 215.9, height: 279.4 },
  Legal: { width: 215.9, height: 355.6 },
};

export const PRINT_MARGIN_BOX: Record<
  PrintMargin,
  { top: string; right: string; bottom: string; left: string; css: string }
> = {
  narrow: { top: "8mm", right: "8mm", bottom: "10mm", left: "8mm", css: "8mm 8mm 10mm" },
  normal: { top: "16mm", right: "14mm", bottom: "18mm", left: "14mm", css: "16mm 14mm 18mm" },
  wide: { top: "22mm", right: "20mm", bottom: "24mm", left: "20mm", css: "22mm 20mm 24mm" },
};

// Chrome honours the CSS `@page` margin over `page.pdf()`'s margin, so this box
// must stay identical to the one in renderPaperPdf() or the export loses it.
export const PRINT_PAGE_MARGIN = PRINT_MARGIN_BOX.normal.css;

export function effectivePrintOrientation(
  options: PaperPrintOptions,
): PrintOrientation {
  if (
    options.printType === "booklet" ||
    options.printType === "divided" ||
    options.pagesPerSheet === 2
  ) {
    return "landscape";
  }
  return options.orientation;
}

export function printPageCss(options: PaperPrintOptions) {
  const orientation = effectivePrintOrientation(options);
  const size = options.paperSize;
  const margin = PRINT_MARGIN_BOX[options.margin].css;
  return `@page { size: ${size} ${orientation}; margin: ${margin}; }`;
}

export const PRINT_LABELS = {
  en: {
    class: "Class",
    subject: "Subject",
    exam: "Exam",
    totalMarks: "Full marks",
    time: "Time",
    hour: "hour",
    hours: "hours",
    minute: "minute",
    minutes: "minutes",
    instructions: "Instructions",
    marks: "Marks",
    answer: "Answer",
    explanation: "Explanation",
    answerKey: "Answer key",
    studentName: "Student name",
    rollNumber: "Roll number",
    draft: "DRAFT",
  },
  bn: {
    class: "শ্রেণি",
    subject: "বিষয়",
    exam: "পরীক্ষা",
    totalMarks: "পূর্ণমান",
    time: "সময়",
    hour: "ঘণ্টা",
    hours: "ঘণ্টা",
    minute: "মিনিট",
    minutes: "মিনিট",
    instructions: "নির্দেশনা",
    marks: "নম্বর",
    answer: "উত্তর",
    explanation: "ব্যাখ্যা",
    answerKey: "উত্তরপত্র",
    studentName: "শিক্ষার্থীর নাম",
    rollNumber: "ক্রমিক নম্বর",
    draft: "খসড়া",
  },
} as const;

export const PRINT_OPTION_KEYS: Record<PrintLocale, readonly string[]> = {
  en: ["A", "B", "C", "D"],
  bn: ["ক", "খ", "গ", "ঘ"],
};

const BENGALI_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export function toBengaliDigits(value: string | number) {
  return String(value).replace(/\d/g, (digit) => BENGALI_DIGITS[Number(digit)]);
}

export function formatPrintNumber(
  value: string | number,
  numerals: PrintNumeralStyle,
) {
  return numerals === "bn" ? toBengaliDigits(value) : String(value);
}

/** 90 → "1 hour 30 minutes", 45 → "45 minutes", 120 → "2 hours". */
export function formatPrintDuration(
  minutes: number,
  locale: PrintLocale,
  numerals: PrintNumeralStyle,
) {
  const labels = PRINT_LABELS[locale];
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const parts: string[] = [];

  if (hours > 0) {
    parts.push(
      `${formatPrintNumber(hours, numerals)} ${hours === 1 ? labels.hour : labels.hours}`,
    );
  }
  if (rest > 0) {
    parts.push(
      `${formatPrintNumber(rest, numerals)} ${rest === 1 ? labels.minute : labels.minutes}`,
    );
  }
  if (parts.length === 0) {
    parts.push(`${formatPrintNumber(0, numerals)} ${labels.minutes}`);
  }
  return parts.join(" ");
}

function firstValue(value: unknown): string {
  if (Array.isArray(value)) return firstValue(value[0]);
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number") return String(value);
  return "";
}

function parseChoice<T extends number>(
  raw: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const parsed = Number(raw);
  return (allowed as readonly number[]).includes(parsed) ? (parsed as T) : fallback;
}

function parseFlag(raw: string, fallback: boolean) {
  if (raw === "") return fallback;
  return !["0", "false", "off"].includes(raw.toLowerCase());
}

function parseFontSize(raw: string, fallback: number) {
  if (raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(
    PRINT_FONT_SIZE_MAX,
    Math.max(PRINT_FONT_SIZE_MIN, Math.round(parsed)),
  );
}

function parseFitPages(raw: string, fallback: number) {
  if (raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = Math.round(parsed);
  if (rounded <= 0) return 0;
  return Math.min(PRINT_FIT_PAGES_MAX, Math.max(PRINT_FIT_PAGES_MIN, rounded));
}

export function parsePrintOptions(
  input: Record<string, unknown> | null | undefined,
  fallback: PaperPrintOptions = defaultPrintOptions,
): PaperPrintOptions {
  const answers = firstValue(input?.answers);
  const labels = firstValue(input?.labels);
  const numerals = firstValue(input?.numerals);
  const orientation = firstValue(input?.orientation);
  const printType = firstValue(input?.printType);
  const paperSize = firstValue(input?.paperSize);
  const margin = firstValue(input?.margin);
  const optionStyle = firstValue(input?.optionStyle);

  return {
    answers: (PRINT_ANSWER_MODES as readonly string[]).includes(answers)
      ? (answers as PrintAnswerMode)
      : fallback.answers,
    labels: (PRINT_LOCALES as readonly string[]).includes(labels)
      ? (labels as PrintLocale)
      : fallback.labels,
    numerals: (PRINT_NUMERALS as readonly string[]).includes(numerals)
      ? (numerals as PrintNumeralStyle)
      : fallback.numerals,
    watermark: parseFlag(firstValue(input?.watermark), fallback.watermark),
    showLogo: parseFlag(firstValue(input?.showLogo), fallback.showLogo),
    showStudentBox: parseFlag(
      firstValue(input?.showStudentBox),
      fallback.showStudentBox,
    ),
    boldQuestionTitles: parseFlag(
      firstValue(input?.boldQuestionTitles),
      fallback.boldQuestionTitles,
    ),
    columns: parseChoice(firstValue(input?.columns), PRINT_COLUMNS, fallback.columns),
    answerSheet: parseFlag(
      firstValue(input?.answerSheet),
      fallback.answerSheet,
    ),
    orientation: (PRINT_ORIENTATIONS as readonly string[]).includes(orientation)
      ? (orientation as PrintOrientation)
      : fallback.orientation,
    pages: parseFitPages(firstValue(input?.pages), fallback.pages),
    printType: (PRINT_TYPES as readonly string[]).includes(printType)
      ? (printType as PrintType)
      : fallback.printType,
    pagesPerSheet: parseChoice(
      firstValue(input?.pagesPerSheet),
      PRINT_PAGES_PER_SHEET,
      fallback.pagesPerSheet,
    ),
    paperSize: (PRINT_PAPER_SIZES as readonly string[]).includes(paperSize)
      ? (paperSize as PrintPaperSize)
      : fallback.paperSize,
    margin: (PRINT_MARGINS as readonly string[]).includes(margin)
      ? (margin as PrintMargin)
      : fallback.margin,
    fontSize: parseFontSize(firstValue(input?.fontSize), fallback.fontSize),
    optionStyle: (PRINT_OPTION_STYLES as readonly string[]).includes(optionStyle)
      ? (optionStyle as PrintOptionStyle)
      : fallback.optionStyle,
    cuttingGuide: parseFlag(
      firstValue(input?.cuttingGuide),
      fallback.cuttingGuide,
    ),
  };
}

export function normalizePrintOptions(
  value: unknown,
  fallback: PaperPrintOptions = defaultPrintOptions,
) {
  return parsePrintOptions(
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : null,
    fallback,
  );
}

export function printOptionsToQuery(options: PaperPrintOptions) {
  const params = new URLSearchParams();
  params.set("answers", options.answers);
  params.set("labels", options.labels);
  params.set("numerals", options.numerals);
  params.set("watermark", options.watermark ? "1" : "0");
  params.set("showLogo", options.showLogo ? "1" : "0");
  params.set("showStudentBox", options.showStudentBox ? "1" : "0");
  params.set("boldQuestionTitles", options.boldQuestionTitles ? "1" : "0");
  params.set("columns", String(options.columns));
  params.set("answerSheet", options.answerSheet ? "1" : "0");
  params.set("orientation", options.orientation);
  params.set("pages", String(options.pages));
  params.set("printType", options.printType);
  params.set("pagesPerSheet", String(options.pagesPerSheet));
  params.set("paperSize", options.paperSize);
  params.set("margin", options.margin);
  params.set("fontSize", String(options.fontSize));
  params.set("optionStyle", options.optionStyle);
  params.set("cuttingGuide", options.cuttingGuide ? "1" : "0");
  return params.toString();
}
