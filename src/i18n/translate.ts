import { bn } from "./catalog/bn";
import type { Locale } from "./locales";

export type MessageKey = keyof typeof bn;
export type Vars = Record<string, string | number>;

/** "Open#invoiceStatus" renders as "Open" in English; the suffix only picks a translation. */
function englishOf(key: string) {
  const hash = key.indexOf("#");
  return hash === -1 ? key : key.slice(0, hash);
}

function interpolate(text: string, vars?: Vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

const pluralRules = new Map<Locale, Intl.PluralRules>();

function pluralFor(locale: Locale, count: number) {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRules.set(locale, rules);
  }
  return rules.select(count);
}

export type Translate = {
  (key: MessageKey, vars?: Vars): string;
  /** Translates a runtime string (parser output, provider errors) when known. */
  text(text: string | null | undefined, vars?: Vars): string;
  plural(
    count: number,
    keys: { one: MessageKey; other: MessageKey },
    vars?: Vars,
  ): string;
};

export function makeTranslate(locale: Locale): Translate {
  const message = (key: MessageKey) =>
    locale === "en" ? englishOf(key) : bn[key];

  const translate = ((key: MessageKey, vars?: Vars) =>
    interpolate(message(key), vars)) as Translate;

  translate.text = (text, vars) => {
    if (!text) return "";
    if (locale === "en") return interpolate(text, vars);
    const known = bn[text as MessageKey];
    return interpolate(known ?? text, vars);
  };

  translate.plural = (count, keys, vars) => {
    const key = pluralFor(locale, count) === "one" ? keys.one : keys.other;
    return translate(key, { count, ...vars });
  };

  return translate;
}

export const translateEnglish = makeTranslate("en");
