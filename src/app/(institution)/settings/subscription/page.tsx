import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, CreditCard, Receipt } from "lucide-react";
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
import { PERMISSIONS } from "@/lib/permissions";
import { loadInvoices, loadSubscription } from "@/lib/subscription";
import type { InvoiceSummary } from "@/lib/subscription";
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

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-border/60 py-3 last:border-0">
      <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="text-sm">{value || "—"}</dd>
    </div>
  );
}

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
}: {
  t: Translate;
  locale: Locale;
  summary: SubscriptionSummary;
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

  return (
    <div className="flex flex-col gap-4">
      {notice ? (
        <div
          className={`flex flex-col gap-0.5 rounded-2xl px-4 py-3 text-sm ${NOTICE_TONE[notice.tone]}`}
        >
          <p className="font-semibold">{notice.title}</p>
          <p className="opacity-90">{notice.detail}</p>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card className="gap-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-medium">{summary.planName}</h2>
              <p className="text-sm text-muted-foreground">
                {t("{days}-day yearly package · plan {plan}", {
                  days: summary.durationDays,
                  plan: summary.planCode,
                })}
              </p>
            </div>
            <Badge variant={meta.variant}>{meta.label}</Badge>
          </div>

          <dl className="mt-1 grid gap-x-8 sm:grid-cols-2">
            <Detail
              label={t("Price")}
              value={t("{price} / year", {
                price: money.format(summary.priceBdt),
              })}
            />
            <Detail
              label={status === "TRIAL" ? t("Trial ends") : t("Renews on")}
              value={formatDate(locale, periodEnd)}
            />
            <Detail
              label={t("Days remaining")}
              value={
                level === "GRACE"
                  ? t.plural(graceLeft, {
                      one: "{count} day of grace",
                      other: "{count} days of grace",
                    })
                  : remaining > 0
                    ? t.plural(remaining, {
                        one: "{count} day",
                        other: "{count} days",
                      })
                    : t("Expired")
              }
            />
            <Detail
              label={t("Cancellation")}
              value={
                summary.cancelAtPeriodEnd
                  ? t("Ends at the current period")
                  : t("Auto-renews")
              }
            />
          </dl>

          <p className="mt-2 text-sm text-muted-foreground">
            {t(
              "Renewals are approved by the platform team after payment. Contact them with your institution ID when you are ready to renew — online payment will be available soon.",
            )}
          </p>
        </Card>

        <Card className="gap-5 p-5">
          <h2 className="text-xl font-medium">{t("Usage")}</h2>
          <UsageBar
            t={t}
            label={t("Questions")}
            used={summary.questionCount}
            limit={summary.maxQuestions}
          />
          <UsageBar
            t={t}
            label={t("Papers")}
            used={summary.paperCount}
            limit={summary.maxPapers}
          />
          <UsageBar
            t={t}
            label={t("Staff accounts")}
            used={summary.staffCount}
            limit={summary.maxStaff}
          />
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
    <Card className="overflow-hidden">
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
  const [summary, invoices] = await Promise.all([
    loadSubscription(tenant.institution.id),
    loadInvoices(tenant.institution.id),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/settings"
        className="inline-flex w-fit items-center gap-2 text-sm font-medium text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t("Setting")}
      </Link>

      <PageHeader
        title={t("Subscription")}
        description={t(
          "Plan, renewal date and limits for {institution}.",
          { institution: tenant.institution.name },
        )}
      />

      {summary ? (
        <PlanBody t={t} locale={locale} summary={summary} />
      ) : (
        <Card className="items-start gap-3 p-6">
          <span className="flex size-11 items-center justify-center rounded-full bg-white">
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
        </Card>
      )}

      <InvoiceHistory t={t} locale={locale} invoices={invoices} />
    </div>
  );
}
