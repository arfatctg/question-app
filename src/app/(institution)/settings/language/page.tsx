import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { getLocale, getT } from "@/i18n/server";
import { requireTenant } from "@/lib/tenant";
import { LanguageForm } from "./language-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Language") };
}

export default async function LanguageSettingsPage() {
  await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/settings"
        className="inline-flex w-fit items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t("Setting")}
      </Link>
      <PageHeader
        title={t("Language")}
        description={t("Choose the language for menus, buttons and messages.")}
      />
      <LanguageForm locale={locale} />
    </div>
  );
}
