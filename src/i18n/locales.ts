export const LOCALES = ["en", "bn"] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_COOKIE = "qp.locale";

/** Used when neither the account nor the platform default says otherwise. */
export const FALLBACK_LOCALE: Locale = "en";

/** A language picker always names each language in that language. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  bn: "বাংলা",
};

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "bn";
}
