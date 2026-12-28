import type { Metadata } from "next";
import Link from "next/link";
import {
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Layers,
  Lock,
  Receipt,
  Sparkles,
  Ticket,
} from "lucide-react";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/i18n/format";
import type { Locale } from "@/i18n/locales";
import { getLocale, getT } from "@/i18n/server";
import type { Translate } from "@/i18n/translate";
import { bdt, invoiceStatus } from "@/lib/master-labels";
import { db } from "@/lib/db";
import { paymentProviders } from "@/lib/payments";
import {
  CLASS_GROUP_LABEL,
  parseEntitlements,
  PLAN_TIER_LABEL,
  type ClassGroupKey,
} from "@/lib/plan-pricing";
import { loadPlanPricingConfig } from "@/lib/plan-pricing-server";
import { PERMISSIONS } from "@/lib/permissions";
import { QUOTA } from "@/lib/quota";
import { loadInvoices, loadSubscription } from "@/lib/subscription";
import type { InvoiceSummary } from "@/lib/subscription";
import { PlanCalculator, type CalculatorClassItem } from "./plan-calculator";
import {
  accessLevel,
  DAY,
  GRACE_DAYS,
  periodEndOf,
} from "@/lib/subscription-state";
import {
  daysUntil,
  effectiveStatus,
  limitReached,
  subscriptionNotice,
  usagePercent,
  type SubscriptionSummary,
} from "@/lib/subscription-status";
import { requirePermission, requireTenant } from "@/lib/tenant";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Subscription") };
}

const STATUS_META = {
  TRIAL: { label: "Trial", variant: "brand" },
  ACTIVE: { label: "Active", variant: "success" },
  PAST_DUE: { label: "Payment overdue", variant: "danger" },
  EXPIRED: { label: "Expired", variant: "danger" },
  CANCELLED: { label: "Cancelled", variant: "warning" },
} as const;

const NOTICE_TONE = {
  warning: "bg-warning/12 text-warning",
  danger: "bg-destructive/10 text-destructive",
  info: "bg-brand-50 text-brand-900",
} as const;

const money = new Intl.NumberFormat("en-BD", {
  style: "currency",
  currency: "BDT",
  maximumFractionDigits: 0,
});

function UsageBar({
  t,
  label,
  used,
  limit,
}: {
  t: Translate;
  label: string;
  used: number;
  limit: number | null;
}) {
  const percent = usagePercent(used, limit);
  const atLimit = limitReached(used, limit);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground tabular-nums">
          {used.toLocaleString("en-US")}
          {limit === null
            ? ` · ${t("unlimited")}`
            : ` / ${limit.toLocaleString("en-US")}`}
        </span>
      </div>
      {limit !== null ? (
        <div className="h-2 overflow-hidden rounded-full bg-surface-alt">
          <div
            className={
              atLimit
                ? "h-full rounded-full bg-destructive"
                : "h-full rounded-full bg-brand"
            }
            style={{ width: `${percent}%` }}
          />
        </div>
      ) : null}
      {atLimit ? (
        <p className="text-xs text-destructive">
          {t("Limit reached. Renew or upgrade before adding more.")}
        </p>
      ) : null}
    </div>
  );
}

function PlanBody({
  t,
  locale,
  summary,
  effectivePriceBdt,
  entitlements,
  groupUsages,
  paperCredits,
}: {
  t: Translate;
  locale: Locale;
  summary: SubscriptionSummary;
  effectivePriceBdt: number;
  entitlements: ReturnType<typeof parseEntitlements>;
  groupUsages: {
    group: ClassGroupKey;
    papersUsed: number;
    papersLimit: number | null;
    scansUsed: number;
    scansLimit: number | null;
  }[];
  paperCredits: number;
}) {
  const level = accessLevel(summary);
  const status = effectiveStatus(summary);
  const meta =
    level === "GRACE"
      ? { label: t("Grace period"), variant: "warning" as const }
      : { label: t.text(STATUS_META[status].label), variant: STATUS_META[status].variant };
  const notice = subscriptionNotice(summary, new Date(), locale);
  const periodEnd = periodEndOf(summary);
  const remaining = daysUntil(periodEnd);
  const graceLeft = daysUntil(
    new Date(periodEnd.getTime() + GRACE_DAYS * DAY),
  );

  const planHeading = entitlements
    ? entitlements.mode === "BUNDLE"
      ? `${PLAN_TIER_LABEL[entitlements.tier ?? "STANDARD"]} · ${(entitlements.classGroups ?? []).map((g) => CLASS_GROUP_LABEL[g]).join(", ") || t("No groups")}`
      : t("Custom ({classes} classes, {subjects} subjects)", {
          classes: entitlements.allowedClassIds?.length ?? 0,
          subjects: entitlements.allowedSubjects?.length ?? 0,
        })
    : summary.planName;

  return (
    <div className="flex flex-col gap-5">
      {notice ? (
        <div
          className={`flex flex-col gap-0.5 rounded-2xl px-4 py-3 text-sm ${NOTICE_TONE[notice.tone]}`}
        >
          <p className="font-semibold">{notice.title}</p>
          <p className="opacity-90">{notice.detail}</p>
        </div>
      ) : null}

      {/* Modern Hero Plan Card */}
      <Card className="gap-5 border-border/80 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand">
              <Sparkles className="size-5" />
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold tracking-tight">
                  {planHeading}
                </h2>
                <Badge variant={meta.variant}>{meta.label}</Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {entitlements ? (
                  <>
                    <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/30 px-2.5 py-0.5 font-medium text-foreground">
                      {entitlements.resultCardEnabled ? (
                        <>
                          <CheckCircle2 className="size-3.5 text-emerald-600" />
                          {t("Result Card: Enabled")}
                        </>
                      ) : (
                        <>
                          <Lock className="size-3.5 text-muted-foreground" />
                          {t("Result Card: Locked")}
                        </>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/30 px-2.5 py-0.5 font-medium text-foreground">
                      {entitlements.attendanceEnabled ? (
                        <>
                          <CheckCircle2 className="size-3.5 text-emerald-600" />
                          {t("Attendance: Enabled")}
                        </>
                      ) : (
                        <>
                          <Lock className="size-3.5 text-muted-foreground" />
                          {t("Attendance: Locked")}
                        </>
                      )}
                    </span>
                  </>
                ) : null}
                <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/30 px-2.5 py-0.5 font-medium text-foreground">
                  <Ticket className="size-3.5 text-brand" />
                  {t("Pay-per-paper credits")}: {paperCredits}
                </span>
              </div>
            </div>
          </div>

          <div className="text-left sm:text-right">
            <div className="text-2xl font-bold tracking-tight tabular-nums">
              {t("{price} / year", { price: money.format(effectivePriceBdt) })}
            </div>
            <div className="text-xs text-muted-foreground">
              {summary.cancelAtPeriodEnd
                ? t("Ends at the current period")
                : t("Auto-renews")}
            </div>
          </div>
        </div>

        <div className="grid gap-3 border-t border-border/60 pt-4 sm:grid-cols-3">
          <div className="flex items-center gap-3 rounded-xl bg-muted/30 px-4 py-3">
            <CalendarClock className="size-4 shrink-0 text-brand" />
            <div>
              <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                {status === "TRIAL" ? t("Trial ends") : t("Renews on")}
              </div>
              <div className="text-sm font-semibold">
                {formatDate(locale, periodEnd)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl bg-muted/30 px-4 py-3">
            <Layers className="size-4 shrink-0 text-brand" />
            <div>
              <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                {t("Days remaining")}
              </div>
              <div className="text-sm font-semibold tabular-nums">
                {level === "GRACE"
                  ? t.plural(graceLeft, {
                      one: "{count} day of grace",
                      other: "{count} days of grace",
                    })
                  : remaining > 0
                    ? t.plural(remaining, {
                        one: "{count} day",
                        other: "{count} days",
                      })
                    : t("Expired")}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl bg-muted/30 px-4 py-3">
            <CreditCard className="size-4 shrink-0 text-brand" />
            <div>
              <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                {t("Questions")}
              </div>
              <div className="text-sm font-semibold tabular-nums">
                {summary.questionCount.toLocaleString("en-US")} ·{" "}
                {entitlements || summary.maxQuestions === null
                  ? t("unlimited")
                  : summary.maxQuestions.toLocaleString("en-US")}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Quota Cards Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {entitlements?.mode === "BUNDLE" ? (
          groupUsages.map((gu) => (
            <Card
              key={gu.group}
              className="gap-4 border-border/80 bg-white p-5 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-base font-semibold">
                  {CLASS_GROUP_LABEL[gu.group]}
                </span>
                <Badge variant="muted">{t("Yearly")}</Badge>
              </div>
              <UsageBar
                t={t}
                label={t("Question papers (yearly)")}
                used={gu.papersUsed}
                limit={gu.papersLimit}
              />
              <UsageBar
                t={t}
                label={t("AI Scans (yearly)")}
                used={gu.scansUsed}
                limit={gu.scansLimit}
              />
            </Card>
          ))
        ) : entitlements?.mode === "CUSTOM" ? (
          <Card className="gap-3 border-border/80 bg-white p-5 shadow-xs md:col-span-2">
            <div className="flex items-center justify-between">
              <span className="text-base font-semibold">
                {t("Custom (Per Class / Per Subject)")}
              </span>
              <Badge variant="success">{t("Unlimited")}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {t(
                "Your selected classes & subjects have unlimited question papers and AI scans for the year.",
              )}
            </p>
          </Card>
        ) : (
          <Card className="gap-4 border-border/80 bg-white p-5 shadow-xs">
            <span className="text-base font-semibold">{t("Usage")}</span>
            <UsageBar
              t={t}
              label={t("Papers")}
              used={summary.paperCount}
              limit={summary.maxPapers}
            />
          </Card>
        )}

        <Card className="gap-4 border-border/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-base font-semibold">{t("Staff accounts")}</span>
            <Badge variant="muted">{t("Workspace")}</Badge>
          </div>
          <UsageBar
            t={t}
            label={t("Staff accounts")}
            used={summary.staffCount}
            limit={summary.maxStaff}
          />
          <div className="flex items-center justify-between border-t border-border/60 pt-3 text-sm">
            <span className="text-muted-foreground">
              {t("Pay-per-paper credits")}
            </span>
            <span className="font-semibold tabular-nums">{paperCredits}</span>
          </div>
        </Card>
      </div>
    </div>
  );
}

function InvoiceHistory({
  t,
  locale,
  invoices,
}: {
  t: Translate;
  locale: Locale;
  invoices: InvoiceSummary[];
}) {
  return (
    <Card className="overflow-hidden border-border/80 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-5 py-4">
        <div>
          <h2 className="text-xl font-medium">{t("Invoices & payments")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Recorded by the platform team. Online payment is coming soon.")}
          </p>
        </div>
      </div>

      {invoices.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
          <Receipt className="size-6 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {t("No invoices yet. They appear here once a payment is recorded.")}
          </p>
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="bg-surface-alt/60 hover:bg-surface-alt/60">
              <TableHead>{t("Invoice")}</TableHead>
              <TableHead>{t("Plan")}</TableHead>
              <TableHead>{t("Issued")}</TableHead>
              <TableHead>{t("Amount")}</TableHead>
              <TableHead>{t("Status")}</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">{t("Open")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.map((invoice) => {
              const meta = invoiceStatus[invoice.status];
              const href = `/settings/subscription/invoices/${invoice.id}`;
              return (
                <TableRow key={invoice.id}>
                  <TableCell className="font-medium text-foreground">
                    <Link href={href} className="hover:underline">
                      {invoice.number}
                    </Link>
                  </TableCell>
                  <TableCell>{invoice.planName}</TableCell>
                  <TableCell>{formatDate(locale, invoice.issuedAt)}</TableCell>
                  <TableCell className="tabular-nums">
                    {bdt(invoice.amountBdt)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={meta.variant}>{t.text(meta.label)}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      href={href}
                      className="text-sm font-medium text-brand hover:underline"
                    >
                      {t("View")}
                    </Link>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}

export default async function SubscriptionPage() {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  requirePermission(tenant, PERMISSIONS.subscriptionView);
  const [summary, invoices, pricingConfig, instRow, subRow, classRows] =
    await Promise.all([
      loadSubscription(tenant.institution.id),
      loadInvoices(tenant.institution.id),
      loadPlanPricingConfig(),
      db.institution.findUnique({
        where: { id: tenant.institution.id },
        select: { paperCredits: true },
      }),
      db.subscription.findFirst({
        where: { institutionId: tenant.institution.id, status: { not: "EXPIRED" } },
        orderBy: [{ createdAt: "desc" }],
        select: { startedAt: true, currentPeriodStart: true, currentPeriodEnd: true, entitlements: true },
      }),
      db.class.findMany({
        where: { isActive: true },
        orderBy: { level: "asc" },
        select: {
          id: true,
          name: true,
          level: true,
          subjects: {
            where: { isActive: true, subject: { isActive: true } },
            orderBy: { subject: { name: "asc" } },
            select: { subject: { select: { id: true, name: true } } },
          },
        },
      }),
    ]);

  const entitlements = subRow ? parseEntitlements(subRow.entitlements) : null;
  const paperCredits = instRow?.paperCredits ?? 0;
  const calculatorClasses: CalculatorClassItem[] = classRows.map((c) => ({
    id: c.id,
    name: c.name,
    level: c.level,
    subjects: c.subjects.map((cs) => cs.subject),
  }));

  type GroupUsage = {
    group: ClassGroupKey;
    papersUsed: number;
    papersLimit: number | null;
    scansUsed: number;
    scansLimit: number | null;
  };

  let groupUsages: GroupUsage[] = [];
  if (entitlements?.mode === "BUNDLE" && subRow) {
    const periodStart = subRow.currentPeriodStart ?? subRow.startedAt;
    const periodEnd = subRow.currentPeriodEnd;
    const groups = entitlements.classGroups ?? [];
    const tier = entitlements.tier ?? "STANDARD";

    groupUsages = await Promise.all(
      groups.map(async (g) => {
        const levelFilter =
          g === "PLAY_5" ? { lte: 5 } : g === "SIX_10" ? { gte: 6, lte: 10 } : { gte: 11 };
        const [papersUsed, scanCounter] = await Promise.all([
          db.paper.count({
            where: {
              institutionId: tenant.institution.id,
              deletedAt: null,
              createdAt: { gte: periodStart, lt: periodEnd },
              class: { level: levelFilter },
            },
          }),
          db.usageCounter.findUnique({
            where: {
              institutionId_key_periodStart: {
                institutionId: tenant.institution.id,
                key: `${QUOTA.extraction}:${g}`,
                periodStart,
              },
            },
            select: { used: true },
          }),
        ]);
        const customLim = entitlements.customLimits?.[g];
        return {
          group: g,
          papersUsed,
          papersLimit:
            customLim?.papers !== undefined
              ? customLim.papers
              : pricingConfig.tiers[tier].limits[g].papers,
          scansUsed: scanCounter?.used ?? 0,
          scansLimit:
            customLim?.scans !== undefined
              ? customLim.scans
              : pricingConfig.tiers[tier].limits[g].scans,
        };
      }),
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <BackLink href="/settings">{t("Setting")}</BackLink>

      <PageHeader
        title={t("Subscription")}
        description={t(
          "Plan, renewal date and limits for {institution}.",
          { institution: tenant.institution.name },
        )}
      />

      {summary ? (
        <PlanBody
          t={t}
          locale={locale}
          summary={summary}
          effectivePriceBdt={
            summary.priceBdt > 0
              ? summary.priceBdt
              : (invoices[0]?.amountBdt ?? 0)
          }
          entitlements={entitlements}
          groupUsages={groupUsages}
          paperCredits={paperCredits}
        />
      ) : (
        <Card className="items-start gap-3 border-border/80 bg-white p-6 shadow-xs">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-50 text-brand">
            <CreditCard className="size-5" />
          </span>
          <h2 className="text-xl font-medium">{t("No plan on record")}</h2>
          <p className="text-sm text-muted-foreground">
            {t(
              "{institution} does not have an active subscription. The platform team can start a trial or a yearly package — quote institution ID {code}.",
              {
                institution: tenant.institution.name,
                code: tenant.institution.code,
              },
            )}
          </p>
          {paperCredits > 0 ? (
            <Badge variant="brand">
              {t("Pay-per-paper credits")}: {paperCredits}
            </Badge>
          ) : null}
        </Card>
      )}

      <PlanCalculator
        pricingConfig={pricingConfig}
        classes={calculatorClasses}
        piprapayEnabled={paymentProviders.PIPRAPAY.configured()}
        activePlanNotice={
          summary && effectiveStatus(summary) === "ACTIVE"
            ? t(
                "You currently have an active plan (valid until {date}). Submitting a new plan purchase will replace it once approved.",
                { date: formatDate(locale, periodEndOf(summary)) },
              )
            : undefined
        }
      />

      <InvoiceHistory t={t} locale={locale} invoices={invoices} />
    </div>
  );
}
