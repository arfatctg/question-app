import { cache } from "react";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { getDefaultLocale } from "@/lib/platform-settings";
import { LOCALE_COOKIE, isLocale, type Locale } from "./locales";
import { makeTranslate, type Translate } from "./translate";

export const LOCALE_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: process.env.NODE_ENV === "production",
  maxAge: 60 * 60 * 24 * 365,
};

export async function writeLocaleCookie(locale: Locale) {
  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, LOCALE_COOKIE_OPTIONS);
}

async function cookieLocale(): Promise<Locale | null> {
  try {
    const store = await cookies();
    const value = store.get(LOCALE_COOKIE)?.value;
    return isLocale(value) ? value : null;
  } catch {
    return null;
  }
}

async function accountLocale(): Promise<Locale | null> {
  try {
    const session = await auth();
    return isLocale(session?.user?.locale) ? session.user.locale : null;
  } catch {
    return null;
  }
}

/**
 * Cookie first, so a language picked in this browser shows immediately; then
 * the account's saved choice, then the platform default. Outside a request
 * scope (unit tests calling actions directly) it reads as the platform default.
 */
export const getLocale = cache(async (): Promise<Locale> => {
  const fromCookie = await cookieLocale();
  if (fromCookie) return fromCookie;
  const fromAccount = await accountLocale();
  if (fromAccount) return fromAccount;
  return getDefaultLocale();
});

export async function getT(): Promise<Translate> {
  return makeTranslate(await getLocale());
}
