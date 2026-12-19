import type { Metadata } from "next";
import { BackLink } from "@/components/ui/back-link";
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
      <BackLink href="/settings">{t("Setting")}</BackLink>
      <PageHeader
        title={t("Language")}
        description={t("Choose the language for menus, buttons and messages.")}
      />
      <LanguageForm locale={locale} />
    </div>
  );
}
