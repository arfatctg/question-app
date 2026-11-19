import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StatCard } from "@/components/stat-card";
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { subscriptionStatus } from "@/lib/master-labels";

function Meter({
  label,
  used,
  limit,
  unlimitedLabel,
}: {
  label: string;
  used: number;
  limit: number;
  unlimitedLabel: string;
}) {
  const unlimited = limit === 0;
  const pct = unlimited ? 0 : Math.min(100, Math.round((used / limit) * 100));
  const tone = pct >= 100 ? "bg-destructive" : pct >= 80 ? "bg-warning" : "bg-brand";

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {used.toLocaleString("en-BD")}
          {unlimited ? ` ${unlimitedLabel}` : ` / ${limit.toLocaleString("en-BD")}`}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface">
        <div
          className={`h-full rounded-full ${unlimited ? "bg-brand-300" : tone}`}
          style={{ width: unlimited ? "12%" : `${Math.max(pct, 2)}%` }}
        />
      </div>
    </div>
  );
}

export async function UsageTab({ institutionId }: { institutionId: string }) {
  const t = await getT();
  const locale = await getLocale();
  const [questionCounts, staff, papers, exams, counters, subscription] =
    await Promise.all([
      db.question.groupBy({
        by: ["status"],
        where: { institutionId, deletedAt: null },
        _count: { _all: true },
      }),
      db.membership.count({ where: { institutionId } }),
      db.paper.count({ where: { institutionId, deletedAt: null } }),
      db.exam.count({ where: { institutionId, deletedAt: null } }),
      db.usageCounter.findMany({
        where: { institutionId },
        orderBy: [{ periodEnd: "desc" }, { key: "asc" }],
        take: 24,
        select: {
          id: true,
          key: true,
          used: true,
          limit: true,
          periodStart: true,
          periodEnd: true,
        },
      }),
      db.subscription.findFirst({
        where: { institutionId },
        orderBy: { currentPeriodEnd: "desc" },
        select: {
          status: true,
          currentPeriodEnd: true,
          plan: { select: { name: true, maxQuestions: true, maxStaff: true } },
        },
      }),
    ]);

  const byStatus = { DRAFT: 0, PUBLISHED: 0, ARCHIVED: 0 };
  for (const row of questionCounts) {
    byStatus[row.status] = row._count._all;
  }
  const totalQuestions = byStatus.DRAFT + byStatus.PUBLISHED + byStatus.ARCHIVED;
  const planStatus = subscription ? subscriptionStatus[subscription.status] : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("Questions")} value={totalQuestions.toLocaleString("en-BD")} />
        <StatCard label={t("Staff")} value={staff.toLocaleString("en-BD")} />
        <StatCard label={t("Question papers")} value={papers.toLocaleString("en-BD")} />
        <StatCard label={t("Exams")} value={exams.toLocaleString("en-BD")} />
      </div>

      <Card className="gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-medium">{t("Plan limits")}</h2>
          {subscription && planStatus ? (
            <div className="flex items-center gap-2 text-sm">
              <Badge variant={planStatus.variant}>{t(planStatus.label)}</Badge>
              <span>{subscription.plan.name}</span>
              <span className="text-muted-foreground">
                {t("renews {date}", {
                  date: formatDate(locale, subscription.currentPeriodEnd),
                })}
              </span>
            </div>
          ) : (
            <span className="text-sm text-muted-foreground">{t("No plan attached")}</span>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Meter
            label={t("Questions")}
            used={totalQuestions}
            limit={subscription?.plan.maxQuestions ?? 0}
            unlimitedLabel={t("/ unlimited")}
          />
          <Meter
            label={t("Staff")}
            used={staff}
            limit={subscription?.plan.maxStaff ?? 0}
            unlimitedLabel={t("/ unlimited")}
          />
        </div>
      </Card>

      <Card className="gap-3 p-5">
        <h2 className="text-xl font-medium">{t("Question status")}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-surface px-4 py-3">
            <p className="text-xs tracking-wide text-muted-foreground uppercase">
              {t("Draft")}
            </p>
            <p className="text-lg font-medium tabular-nums">{byStatus.DRAFT}</p>
          </div>
          <div className="rounded-2xl bg-surface px-4 py-3">
            <p className="text-xs tracking-wide text-muted-foreground uppercase">
              {t("Published")}
            </p>
            <p className="text-lg font-medium tabular-nums">{byStatus.PUBLISHED}</p>
          </div>
          <div className="rounded-2xl bg-surface px-4 py-3">
            <p className="text-xs tracking-wide text-muted-foreground uppercase">
              {t("Archived")}
            </p>
            <p className="text-lg font-medium tabular-nums">{byStatus.ARCHIVED}</p>
          </div>
        </div>
      </Card>

      <Card className="gap-3 p-5">
        <h2 className="text-xl font-medium">{t("Metered counters")}</h2>
        {counters.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            {t("Nothing metered yet. Counters appear here once the institution starts using metered features such as AI extraction.")}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("Counter")}</TableHead>
                <TableHead>{t("Period")}</TableHead>
                <TableHead className="text-right">{t("Used")}</TableHead>
                <TableHead className="text-right">{t("Limit")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {counters.map((counter) => (
                <TableRow key={counter.id}>
                  <TableCell className="font-medium">{counter.key}</TableCell>
                  <TableCell className="text-xs">
                    {formatDate(locale, counter.periodStart)} –{" "}
                    {formatDate(locale, counter.periodEnd)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {counter.used.toLocaleString("en-BD")}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {counter.limit === null
                      ? t("Unlimited")
                      : counter.limit.toLocaleString("en-BD")}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
