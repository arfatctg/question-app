export const WEEKDAYS: readonly {
  day: number; // 0 = Sunday .. 6 = Saturday
  shortEn: string;
  labelEn: string;
  shortBn: string;
  labelBn: string;
}[] = [
  { day: 6, shortEn: "Sat", labelEn: "Saturday", shortBn: "শনি", labelBn: "শনিবার" },
  { day: 0, shortEn: "Sun", labelEn: "Sunday", shortBn: "রবি", labelBn: "রবিবার" },
  { day: 1, shortEn: "Mon", labelEn: "Monday", shortBn: "সোম", labelBn: "সোমবার" },
  { day: 2, shortEn: "Tue", labelEn: "Tuesday", shortBn: "মঙ্গল", labelBn: "মঙ্গলবার" },
  { day: 3, shortEn: "Wed", labelEn: "Wednesday", shortBn: "বুধ", labelBn: "বুধবার" },
  { day: 4, shortEn: "Thu", labelEn: "Thursday", shortBn: "বৃহঃ", labelBn: "বৃহস্পতিবার" },
  { day: 5, shortEn: "Fri", labelEn: "Friday", shortBn: "শুক্র", labelBn: "শুক্রবার" },
];

/** Default BD school weekly off-day: Friday (5). */
export const DEFAULT_WEEKLY_HOLIDAYS: number[] = [5];

export function normalizeWeeklyHolidays(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [...DEFAULT_WEEKLY_HOLIDAYS];
  const unique = Array.from(
    new Set(
      raw
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6),
    ),
  ).sort((a, b) => a - b);
  return unique;
}

export function readWeeklyHolidays(settings: unknown): number[] {
  if (!settings || typeof settings !== "object") {
    return [...DEFAULT_WEEKLY_HOLIDAYS];
  }
  const obj = settings as Record<string, unknown>;
  if (!("weeklyHolidays" in obj)) return [...DEFAULT_WEEKLY_HOLIDAYS];
  return normalizeWeeklyHolidays(obj.weeklyHolidays);
}

export function mergeWeeklyHolidays(
  settings: unknown,
  days: number[],
): Record<string, unknown> {
  const base =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? { ...(settings as Record<string, unknown>) }
      : {};
  base.weeklyHolidays = normalizeWeeklyHolidays(days);
  return base;
}

export type InstitutionHolidayItem = {
  id: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  title: string;
  titleBn: string | null;
  note: string | null;
};

export type DateHolidayInfo = {
  isWeeklyHoliday: boolean;
  weekday: number;
  specialHolidays: InstitutionHolidayItem[];
};

export function isoWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function weekdayLabel(day: number, isBn: boolean): string {
  const found = WEEKDAYS.find((w) => w.day === day);
  if (!found) return "";
  return isBn ? found.labelBn : found.labelEn;
}

export function resolveDateHoliday(
  isoDate: string,
  weeklyHolidays: number[],
  holidays: InstitutionHolidayItem[],
): DateHolidayInfo {
  const weekday = isoWeekday(isoDate);
  const isWeeklyHoliday = weeklyHolidays.includes(weekday);
  const specialHolidays = holidays.filter(
    (h) => isoDate >= h.startDate && isoDate <= h.endDate,
  );
  return { isWeeklyHoliday, weekday, specialHolidays };
}

export function isDateHoliday(info: DateHolidayInfo): boolean {
  return info.isWeeklyHoliday || info.specialHolidays.length > 0;
}
