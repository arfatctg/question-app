"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { getT, writeLocaleCookie } from "@/i18n/server";
import { isLocale, type Locale } from "@/i18n/locales";
import { makeTranslate, type Translate } from "@/i18n/translate";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/form-state";

async function applyLocale(locale: Locale, t: Translate): Promise<ActionState> {
  await writeLocaleCookie(locale);

  const session = await auth().catch(() => null);
  if (session?.user?.id) {
    try {
      await db.user.update({
        where: { id: session.user.id },
        data: { locale },
      });
    } catch {
      return { error: t("Could not save the language.") };
    }
  }

  revalidatePath("/", "layout");
  return { success: makeTranslate(locale)("Your language was saved.") };
}

/** Called by the header switcher with the chosen value. */
export async function setLocale(locale: string): Promise<ActionState> {
  const t = await getT();
  if (!isLocale(locale)) return { error: t("Choose a language.") };
  return applyLocale(locale, t);
}

export async function updateLocale(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const value = formData.get("locale");
  if (!isLocale(value)) return { error: t("Choose a language.") };
  return applyLocale(value, t);
}
