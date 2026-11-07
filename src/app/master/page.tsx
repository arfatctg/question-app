import type { Metadata } from "next";
import Link from "next/link";
import { Plus, ShieldAlert } from "lucide-react";
import { LinkListCard } from "@/components/link-list-card";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { db } from "@/lib/db";

export const metadata: Metadata = {
  title: "Master Overview",
};

const dayFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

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

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Master overview"
        description="Manage institutions, subscriptions and the shared question bank."
        actions={
          <Button asChild>
            <Link href="/master/institutions">
              New institution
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
          Your platform role does not include access to that area.
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          label="Institutions"
          value={institutionTotal}
          hint={`${activeTenants} active tenant${activeTenants === 1 ? "" : "s"}`}
        />
        <StatCard
          label="Paid subscriptions"
          value={paidSubscriptions}
          hint="Currently active"
        />
        <StatCard
          label="Trials ending"
          value={trialsEnding}
          hint="Next 7 days"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <LinkListCard
          title="Recent Institutions"
          href="/master/institutions"
          items={recentInstitutions.map((institution) => ({
            label: institution.name,
            value: institution.code,
          }))}
          emptyLabel="No institutions onboarded yet."
        />
        <LinkListCard
          title="Renewals Due"
          href="/master/subscriptions"
          items={renewals.map((subscription) => ({
            label: subscription.institution.name,
            value: dayFormatter.format(subscription.currentPeriodEnd),
          }))}
          emptyLabel="No renewals due in the next 30 days."
        />
        <LinkListCard
          title="Global Question Bank"
          href="/master/questions"
          items={[
            { label: "Published questions", value: publishedQuestions },
            { label: "Drafts", value: draftQuestions },
            { label: "Archived", value: archivedQuestions },
            ...(renewalsDue > 0
              ? [{ label: "Renewals due (30d)", value: renewalsDue }]
              : []),
          ]}
          emptyLabel="No questions yet."
        />
      </div>
    </div>
  );
}
