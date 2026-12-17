import type { Locale } from "./locales";

/**
 * Bengali month names with Western digits: `u-nu-latn` keeps 0-9 so marks,
 * counts and dates added to Bengali text match the numbers used elsewhere.
 */
const DATE_LOCALES: Record<Locale, string> = {
  en: "en-GB",
  bn: "bn-BD-u-nu-latn",
};

type DateInput = Date | string | number;

export function formatDate(locale: Locale, value: DateInput) {
  return new Intl.DateTimeFormat(DATE_LOCALES[locale], {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}

export function formatDateWithDay(locale: Locale, value: DateInput) {
  return new Intl.DateTimeFormat(DATE_LOCALES[locale], {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}

export function formatDateTime(locale: Locale, value: DateInput) {
  return new Intl.DateTimeFormat(DATE_LOCALES[locale], {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}
