export const PRINT_ANSWER_MODES = ["none", "inline", "separate"] as const;
export const PRINT_LOCALES = ["en", "bn"] as const;
export const PRINT_NUMERALS = ["en", "bn"] as const;

export type PrintAnswerMode = (typeof PRINT_ANSWER_MODES)[number];
export type PrintLocale = (typeof PRINT_LOCALES)[number];
export type PrintNumeralStyle = (typeof PRINT_NUMERALS)[number];

export type PaperPrintOptions = {
  answers: PrintAnswerMode;
  labels: PrintLocale;
  numerals: PrintNumeralStyle;
  watermark: boolean;
};

export const defaultPrintOptions: PaperPrintOptions = {
  answers: "none",
  labels: "en",
  numerals: "en",
  watermark: true,
};

export const PRINT_LABELS = {
  en: {
    class: "Class",
    subject: "Subject",
    exam: "Exam",
    totalMarks: "Total marks",
    time: "Time",
    minutes: "minutes",
    instructions: "Instructions",
    marks: "Marks",
    answer: "Answer",
    explanation: "Explanation",
    answerKey: "Answer key",
    end: "— End of paper —",
    draft: "DRAFT",
  },
  bn: {
    class: "শ্রেণি",
    subject: "বিষয়",
    exam: "পরীক্ষা",
    totalMarks: "মোট নম্বর",
    time: "সময়",
    minutes: "মিনিট",
    instructions: "নির্দেশনা",
    marks: "নম্বর",
    answer: "উত্তর",
    explanation: "ব্যাখ্যা",
    answerKey: "উত্তরপত্র",
    end: "— প্রশ্নপত্র সমাপ্ত —",
    draft: "খসড়া",
  },
} as const;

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

function firstValue(value: unknown): string {
  if (Array.isArray(value)) return firstValue(value[0]);
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number") return String(value);
  return "";
}

export function parsePrintOptions(
  input: Record<string, unknown> | null | undefined,
  fallback: PaperPrintOptions = defaultPrintOptions,
): PaperPrintOptions {
  const answers = firstValue(input?.answers);
  const labels = firstValue(input?.labels);
  const numerals = firstValue(input?.numerals);
  const watermark = firstValue(input?.watermark);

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
    watermark:
      watermark === ""
        ? fallback.watermark
        : !["0", "false", "off"].includes(watermark.toLowerCase()),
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
  return params.toString();
}
