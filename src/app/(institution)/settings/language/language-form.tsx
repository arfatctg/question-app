"use client";

import * as React from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { LOCALES, LOCALE_NAMES, type Locale } from "@/i18n/locales";
import { updateLocale } from "@/lib/locale-actions";
import { emptyActionState } from "@/lib/form-state";
import { cn } from "@/lib/utils";

export function LanguageForm({ locale }: { locale: Locale }) {
  const t = useT();
  const router = useRouter();
  const [state, dispatch, pending] = useActionState(
    updateLocale,
    emptyActionState,
  );

  React.useEffect(() => {
    if (state.success) {
      toast.success(state.success);
      router.refresh();
    }
    if (state.error) toast.error(state.error);
  }, [state, router]);

  return (
    <form action={dispatch} className="flex max-w-2xl flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2">
        {LOCALES.map((value) => (
          <label
            key={value}
            className="flex cursor-pointer items-center gap-3 rounded-card bg-card p-5 transition has-[:checked]:bg-surface-alt has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/40 has-[:focus-visible]:outline-none"
          >
            <input
              type="radio"
              name="locale"
              value={value}
              defaultChecked={value === locale}
              className="size-4 accent-[var(--brand)]"
            />
            <span
              className={cn(
                "text-base font-medium",
                value === "bn" && "font-bengali",
              )}
            >
              {LOCALE_NAMES[value]}
            </span>
          </label>
        ))}
      </div>

      <p className="text-sm text-muted-foreground">
        {t("Applies to your account on every device you sign in to.")}{" "}
        {t("Questions and other entered content are not translated.")}
      </p>

      <Button type="submit" disabled={pending} className="h-12 w-fit px-8">
        {pending ? <Loader2 className="animate-spin" /> : null}
        {t("Save")}
      </Button>
    </form>
  );
}
