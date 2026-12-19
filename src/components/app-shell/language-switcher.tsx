"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Languages } from "lucide-react";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocale, useT } from "@/i18n/client";
import { LOCALES, LOCALE_NAMES, isLocale } from "@/i18n/locales";
import { setLocale } from "@/lib/locale-actions";
import { cn } from "@/lib/utils";

export function LanguageSwitcher({ className }: { className?: string }) {
  const locale = useLocale();
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  function change(next: string) {
    if (!isLocale(next) || next === locale) return;
    startTransition(async () => {
      const result = await setLocale(next);
      if (result.error) toast.error(result.error);
      router.refresh();
    });
  }

  return (
    <Select value={locale} onValueChange={change} disabled={pending}>
      <SelectTrigger
        aria-label={t("Language")}
        className={cn(
          "h-10 w-auto shrink-0 gap-2 rounded-xl border-border/80 bg-white px-3.5 text-sm font-medium shadow-xs",
          className,
        )}
      >
        <Languages className="size-4 shrink-0 opacity-70" />
        <SelectValue>{LOCALE_NAMES[locale]}</SelectValue>
      </SelectTrigger>
      <SelectContent align="end" className="min-w-[140px]">
        {LOCALES.map((value) => (
          <SelectItem key={value} value={value}>
            {LOCALE_NAMES[value]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
