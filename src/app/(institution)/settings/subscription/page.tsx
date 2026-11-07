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
  formatDate,
  limitReached,
  subscriptionNotice,
  usagePercent,
  type SubscriptionSummary,
} from "@/lib/subscription-status";
import { requirePermission, requireTenant } from "@/lib/tenant";

export const metadata: Metadata = {
  title: "Subscription",
};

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
  label,
  used,
  limit,
}: {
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
          {limit === null ? " · unlimited" : ` / ${limit.toLocaleString("en-US")}`}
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
          Limit reached. Renew or upgrade before adding more.
        </p>
      ) : null}
    </div>
  );
}

function PlanBody({ summary }: { summary: SubscriptionSummary }) {
  const level = accessLevel(summary);
  const status = effectiveStatus(summary);
  const meta =
    level === "GRACE"
      ? { label: "Grace period", variant: "warning" as const }
      : STATUS_META[status];
  const notice = subscriptionNotice(summary);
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
                {summary.durationDays}-day yearly package · plan{" "}
                {summary.planCode}
              </p>
            </div>
            <Badge variant={meta.variant}>{meta.label}</Badge>
          </div>

          <dl className="mt-1 grid gap-x-8 sm:grid-cols-2">
            <Detail label="Price" value={`${money.format(summary.priceBdt)} / year`} />
            <Detail
              label={status === "TRIAL" ? "Trial ends" : "Renews on"}
              value={formatDate(periodEnd)}
            />
            <Detail
              label="Days remaining"
              value={
                level === "GRACE"
                  ? `${graceLeft} day${graceLeft === 1 ? "" : "s"} of grace`
                  : remaining > 0
                    ? `${remaining} day${remaining === 1 ? "" : "s"}`
                    : "Expired"
              }
            />
            <Detail
              label="Cancellation"
              value={
                summary.cancelAtPeriodEnd
                  ? "Ends at the current period"
                  : "Auto-renews"
              }
            />
          </dl>

          <p className="mt-2 text-sm text-muted-foreground">
            Renewals are approved by the platform team after payment. Contact
            them with your institution ID when you are ready to renew — online
            payment will be available soon.
          </p>
        </Card>

        <Card className="gap-5 p-5">
          <h2 className="text-xl font-medium">Usage</h2>
          <UsageBar
            label="Questions"
            used={summary.questionCount}
            limit={summary.maxQuestions}
          />
          <UsageBar
            label="Papers"
            used={summary.paperCount}
            limit={summary.maxPapers}
          />
          <UsageBar
            label="Staff accounts"
            used={summary.staffCount}
            limit={summary.maxStaff}
          />
        </Card>
      </div>
    </div>
  );
}

function InvoiceHistory({ invoices }: { invoices: InvoiceSummary[] }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-5 py-4">
        <div>
          <h2 className="text-xl font-medium">Invoices &amp; payments</h2>
          <p className="text-sm text-muted-foreground">
            Recorded by the platform team. Online payment is coming soon.
          </p>
        </div>
      </div>

      {invoices.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
          <Receipt className="size-6 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            No invoices yet. They appear here once a payment is recorded.
          </p>
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="bg-surface-alt/60 hover:bg-surface-alt/60">
              <TableHead>Invoice</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead>Issued</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Open</span>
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
                  <TableCell>{formatDate(invoice.issuedAt)}</TableCell>
                  <TableCell className="tabular-nums">
                    {bdt(invoice.amountBdt)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={meta.variant}>{meta.label}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      href={href}
                      className="text-sm font-medium text-brand hover:underline"
                    >
                      View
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
        Setting
      </Link>

      <PageHeader
        title="Subscription"
        description={`Plan, renewal date and limits for ${tenant.institution.name}.`}
      />

      {summary ? (
        <PlanBody summary={summary} />
      ) : (
        <Card className="items-start gap-3 p-6">
          <span className="flex size-11 items-center justify-center rounded-full bg-white">
            <CreditCard className="size-5" />
          </span>
          <h2 className="text-xl font-medium">No plan on record</h2>
          <p className="text-sm text-muted-foreground">
            {tenant.institution.name} does not have an active subscription. The
            platform team can start a trial or a yearly package — quote
            institution ID{" "}
            <span className="font-mono">{tenant.institution.code}</span>.
          </p>
        </Card>
      )}

      <InvoiceHistory invoices={invoices} />
    </div>
  );
}
