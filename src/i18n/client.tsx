"use client";

import * as React from "react";
import type { Locale } from "./locales";
import { makeTranslate, translateEnglish, type Translate } from "./translate";

const LocaleContext = React.createContext<Locale>("en");
const TranslateContext = React.createContext<Translate>(translateEnglish);

export function LocaleProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  const t = React.useMemo(() => makeTranslate(locale), [locale]);
  return (
    <LocaleContext.Provider value={locale}>
      <TranslateContext.Provider value={t}>{children}</TranslateContext.Provider>
    </LocaleContext.Provider>
  );
}

export function useLocale() {
  return React.useContext(LocaleContext);
}

export function useT() {
  return React.useContext(TranslateContext);
}
