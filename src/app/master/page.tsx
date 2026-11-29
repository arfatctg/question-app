import type { Metadata } from "next";
import Link from "next/link";
import { Plus, ShieldAlert } from "lucide-react";
import { LinkListCard } from "@/components/link-list-card";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Master Overview") };
}

function addDays(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date;
}

export default async function MasterOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const t = await getT();
  const locale = await getLocale();
  const dayFormatter = new Intl.DateTimeFormat(
    locale === "en" ? "en-GB" : "bn-BD-u-nu-latn",
    { day: "numeric", month: "short" },
  );
  const { denied } = await searchParams;
  const now = new Date();
  const soon = addDays(7);
  const renewalWindow = addDays(30);

  const [
    institutionTotal,
    activeTenants,
    paidSubscriptions,
    trialsEnding,
    renewalsDue,
    publishedQuestions,
    draftQuestions,
    archivedQuestions,
    primaryQuestionRows,
    recentInstitutions,
    renewals,
  ] = await Promise.all([
    db.institution.count({ where: { deletedAt: null } }),
    db.institution.count({ where: { deletedAt: null, status: "ACTIVE" } }),
    db.subscription.count({ where: { status: "ACTIVE" } }),
    db.subscription.count({
      where: {
        status: "TRIAL",
        currentPeriodEnd: { gte: now, lte: soon },
      },
    }),
    db.subscription.count({
      where: {
        status: { in: ["ACTIVE", "PAST_DUE"] },
        currentPeriodEnd: { gte: now, lte: renewalWindow },
      },
    }),
    db.question.count({
      where: { institutionId: null, deletedAt: null, status: "PUBLISHED" },
    }),
    db.question.count({
      where: { institutionId: null, deletedAt: null, status: "DRAFT" },
    }),
    db.question.count({
      where: { institutionId: null, deletedAt: null, status: "ARCHIVED" },
    }),
    db.$queryRaw<Array<{ items: number }>>`
      select coalesce(sum(jsonb_array_length(payload->'items')), 0)::int as items
      from questions
      where "institutionId" is null
        and "deletedAt" is null
        and status = 'PUBLISHED'::"QuestionStatus"
        and type = 'GROUP'::"QuestionType"
    `,
    db.institution.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, name: true, code: true },
    }),
    db.subscription.findMany({
      where: {
        status: { in: ["ACTIVE", "TRIAL", "PAST_DUE"] },
        currentPeriodEnd: { gte: now, lte: renewalWindow },
      },
      orderBy: { currentPeriodEnd: "asc" },
      take: 5,
      select: {
        id: true,
        status: true,
        currentPeriodEnd: true,
        institution: { select: { name: true } },
        plan: { select: { name: true } },
      },
    }),
  ]);
  const primaryQuestions = primaryQuestionRows[0]?.items ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Master overview")}
        description={t("Manage institutions, subscriptions and the shared question bank.")}
        actions={
          <Button asChild>
            <Link href="/master/institutions">
              {t("New institution")}
              <Plus />
            </Link>
          </Button>
        }
      />

      {denied ? (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <ShieldAlert className="size-4 shrink-0" />
          {t("Your platform role does not include access to that area.")}
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          label={t("Institutions")}
          value={institutionTotal}
          hint={t.plural(activeTenants, {
            one: "{count} active tenant",
            other: "{count} active tenants",
          })}
        />
        <StatCard
          label={t("Paid subscriptions")}
          value={paidSubscriptions}
          hint={t("Currently active")}
        />
        <StatCard
          label={t("Trials ending")}
          value={trialsEnding}
          hint={t("Next 7 days")}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <LinkListCard
          title={t("Recent Institutions")}
          href="/master/institutions"
          items={recentInstitutions.map((institution) => ({
            label: institution.name,
            value: institution.code,
          }))}
          emptyLabel={t("No institutions onboarded yet.")}
        />
        <LinkListCard
          title={t("Renewals Due")}
          href="/master/subscriptions"
          items={renewals.map((subscription) => ({
            label: subscription.institution.name,
            value: dayFormatter.format(subscription.currentPeriodEnd),
          }))}
          emptyLabel={t("No renewals due in the next 30 days.")}
        />
        <LinkListCard
          title={t("Global Question Bank")}
          href="/master/questions"
          items={[
            { label: t("Published questions"), value: publishedQuestions },
            { label: t("Primary questions"), value: primaryQuestions },
            { label: t("Drafts"), value: draftQuestions },
            { label: t("Archived"), value: archivedQuestions },
            ...(renewalsDue > 0
              ? [{ label: t("Renewals due (30d)"), value: renewalsDue }]
              : []),
          ]}
          emptyLabel={t("No questions yet.")}
        />
      </div>
    </div>
  );
}
