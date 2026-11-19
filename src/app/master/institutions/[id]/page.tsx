import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import type { MessageKey } from "@/i18n/translate";
import { db } from "@/lib/db";
import { institutionStatus } from "@/lib/master-labels";
import { cn } from "@/lib/utils";
import { SupportSessionButton } from "../support-session-button";
import { AuditTab } from "./audit-tab";
import { GenerationTab } from "./generation-tab";
import { PeopleTab } from "./people-tab";
import { ProfileTab } from "./profile-tab";
import { SubscriptionTab } from "./subscription-tab";
import { ThemeTab } from "./theme-tab";
import { UsageTab } from "./usage-tab";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Institution") };
}

const TABS: { key: string; label: MessageKey }[] = [
  { key: "profile", label: "Profile" },
  { key: "people", label: "People" },
  { key: "subscription", label: "Subscription" },
  { key: "theme", label: "Theme" },
  { key: "generation", label: "AI" },
  { key: "usage", label: "Usage" },
  { key: "audit", label: "Audit" },
];

type TabKey = (typeof TABS)[number]["key"];

const typeLabel = {
  SCHOOL: "School",
  COACHING_CENTER: "Coaching centre",
} as const;

export default async function InstitutionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const t = await getT();
  const { id } = await params;
  const { tab } = await searchParams;
  const activeTab: TabKey = TABS.some((item) => item.key === tab)
    ? (tab as TabKey)
    : "profile";

  const institution = await db.institution.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      code: true,
      type: true,
      status: true,
      brandColor: true,
      createdAt: true,
      _count: {
        select: {
          memberships: true,
          questions: true,
          papers: true,
        },
      },
    },
  });

  if (!institution) notFound();

  const status = institutionStatus[institution.status];

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/master/institutions"
        className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t("All institutions")}
      </Link>

      <PageHeader
        title={institution.name}
        description={[
          institution.code,
          t(typeLabel[institution.type]),
          t.plural(institution._count.memberships, {
            one: "{count} staff member",
            other: "{count} staff",
          }),
          t.plural(institution._count.questions, {
            one: "{count} question",
            other: "{count} questions",
          }),
          t.plural(institution._count.papers, {
            one: "{count} paper",
            other: "{count} papers",
          }),
        ].join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            <Badge variant={status.variant}>{t(status.label)}</Badge>
            {institution.status === "ACTIVE" ? (
              <SupportSessionButton
                institutionId={institution.id}
                institutionName={institution.name}
              />
            ) : null}
          </div>
        }
      />

      <nav
        aria-label={t("Institution sections")}
        className="flex flex-wrap gap-1 rounded-full bg-surface p-1"
      >
        {TABS.map((item) => {
          const isActive = item.key === activeTab;
          return (
            <Link
              key={item.key}
              href={`/master/institutions/${institution.id}?tab=${item.key}`}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "rounded-full px-4 py-2 text-sm transition",
                isActive
                  ? "bg-white font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(item.label)}
            </Link>
          );
        })}
      </nav>

      {activeTab === "profile" ? <ProfileTab institutionId={institution.id} /> : null}
      {activeTab === "people" ? <PeopleTab institutionId={institution.id} /> : null}
      {activeTab === "subscription" ? (
        <SubscriptionTab
          institutionId={institution.id}
          institutionName={institution.name}
        />
      ) : null}
      {activeTab === "theme" ? (
        <ThemeTab
          institutionId={institution.id}
          institutionName={institution.name}
        />
      ) : null}
      {activeTab === "generation" ? (
        <GenerationTab
          institutionId={institution.id}
          institutionName={institution.name}
        />
      ) : null}
      {activeTab === "usage" ? <UsageTab institutionId={institution.id} /> : null}
      {activeTab === "audit" ? <AuditTab institutionId={institution.id} /> : null}
    </div>
  );
}
