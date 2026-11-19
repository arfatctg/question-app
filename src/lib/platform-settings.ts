import { cache } from "react";
import { PLATFORM_DEFAULTS_KEY } from "@/lib/branding";
import { db } from "@/lib/db";
import { FALLBACK_LOCALE, isLocale, type Locale } from "@/i18n/locales";

/**
 * Textbooks are parked until the master turns them back on, so an absent or
 * malformed value reads as "off" rather than as "on".
 */
export function readBooksEnabled(value: unknown): boolean {
  const stored =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return stored.booksEnabled === true;
}

export const getBooksEnabled = cache(async (): Promise<boolean> => {
  const row = await db.platformSetting.findUnique({
    where: { key: PLATFORM_DEFAULTS_KEY },
    select: { value: true },
  });
  return readBooksEnabled(row?.value);
});

/** The language a new account starts in, set by the master under Settings. */
export function readDefaultLocale(value: unknown): Locale {
  const stored =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return isLocale(stored.locale) ? stored.locale : FALLBACK_LOCALE;
}

export const getDefaultLocale = cache(async (): Promise<Locale> => {
  const row = await db.platformSetting.findUnique({
    where: { key: PLATFORM_DEFAULTS_KEY },
    select: { value: true },
  });
  return readDefaultLocale(row?.value);
});
