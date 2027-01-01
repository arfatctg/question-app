import { toBengaliDigits } from "@/lib/pdf/print-options";

export type BoardOption = {
  value: string;
  label: string;
  labelBn: string;
};

export const BANGLADESH_BOARDS: readonly BoardOption[] = [
  { value: "Dhaka Board", label: "Dhaka Board", labelBn: "ঢাকা বোর্ড" },
  { value: "Rajshahi Board", label: "Rajshahi Board", labelBn: "রাজশাহী বোর্ড" },
  { value: "Cumilla Board", label: "Cumilla Board", labelBn: "কুমিল্লা বোর্ড" },
  { value: "Chattogram Board", label: "Chattogram Board", labelBn: "চট্টগ্রাম বোর্ড" },
  { value: "Barishal Board", label: "Barishal Board", labelBn: "বরিশাল বোর্ড" },
  { value: "Jashore Board", label: "Jashore Board", labelBn: "যশোর বোর্ড" },
  { value: "Sylhet Board", label: "Sylhet Board", labelBn: "সিলেট বোর্ড" },
  { value: "Dinajpur Board", label: "Dinajpur Board", labelBn: "দিনাজপুর বোর্ড" },
  { value: "Mymensingh Board", label: "Mymensingh Board", labelBn: "ময়মনসিংহ বোর্ড" },
  { value: "All Boards", label: "Combined (All Boards)", labelBn: "অভিন্ন প্রশ্ন (সকল বোর্ড)" },
  { value: "Madrasah Board", label: "Madrasah Board", labelBn: "মাদ্রাসা বোর্ড" },
  { value: "Technical Board", label: "Technical Board", labelBn: "কারিগরি বোর্ড" },
] as const;

const BOARD_BN_MAP = new Map<string, string>(
  BANGLADESH_BOARDS.map((b) => [b.value.toLowerCase(), b.labelBn]),
);

export function boardDisplayName(
  boardName: string | null | undefined,
  bengali: boolean,
): string {
  const trimmed = boardName?.trim() ?? "";
  if (!trimmed) return "";
  if (!bengali) return trimmed;
  return BOARD_BN_MAP.get(trimmed.toLowerCase()) ?? trimmed;
}

export function formatBoardYearBadge(
  boardName: string | null | undefined,
  boardYear: number | null | undefined,
  bengali: boolean,
  fallbackSource?: string | null,
): string | null {
  const name = boardDisplayName(boardName, bengali);
  const year =
    boardYear && Number.isFinite(boardYear)
      ? bengali
        ? toBengaliDigits(boardYear)
        : String(boardYear)
      : "";
  if (name && year) return `${name} ${year}`;
  if (name) return name;
  if (year) return year;
  return fallbackSource?.trim() || null;
}

export function parseBoardYearParam(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1990 || parsed > 2100) return null;
  return parsed;
}
