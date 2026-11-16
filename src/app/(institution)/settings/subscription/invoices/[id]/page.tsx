import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getBranding } from "@/lib/branding";
import { db } from "@/lib/db";
import { bdt, invoiceStatus, paymentProvider } from "@/lib/master-labels";
import { PERMISSIONS } from "@/lib/permissions";
import { formatDate } from "@/lib/subscription-status";
import { requirePermission, requireTenant } from "@/lib/tenant";
import { PrintInvoiceButton } from "./print-button";

export const metadata: Metadata = {
  title: "Invoice",
};

type InvoicePageProps = {
  params: Promise<{ id: string }>;
};

const PAYMENT_STATUS = {
  PENDING: { label: "Pending", variant: "warning" },
  SUCCEEDED: { label: "Succeeded", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
  REFUNDED: { label: "Refunded", variant: "muted" },
} as const;

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export default async function InvoicePage({ params }: InvoicePageProps) {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.subscriptionView);
  const { id } = await params;
  const branding = await getBranding();

  // Scoped to the tenant's own institution, so another school's invoice id
  // resolves to a 404 rather than leaking its details.
  const invoice = await db.invoice.findFirst({
    where: { id, institutionId: tenant.institution.id },
    select: {
      id: true,
      number: true,
      amountBdt: true,
      status: true,
      issuedAt: true,
      dueAt: true,
      paidAt: true,
      notes: true,
      institution: {
        select: {
          name: true,
          code: true,
          address: true,
          phone: true,
          email: true,
          logoUrl: true,
        },
      },
      subscription: {
        select: {
          currentPeriodStart: true,
          currentPeriodEnd: true,
          plan: { select: { name: true, durationDays: true } },
        },
      },
      payments: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          provider: true,
          status: true,
          amountBdt: true,
          transactionId: true,
          paidAt: true,
          createdAt: true,
        },
      },
    },
  });

  if (!invoice) notFound();

  const meta = invoiceStatus[invoice.status];
  const { institution, subscription } = invoice;
  const periodStart = subscription.currentPeriodStart;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href="/settings/subscription"
          className="inline-flex w-fit items-center gap-2 text-sm font-medium text-muted-foreground transition hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          Subscription
        </Link>
        <PrintInvoiceButton />
      </div>

      <Card className="mx-auto w-full max-w-3xl p-8 print:max-w-none print:rounded-none print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-border pb-6">
          <div className="flex items-start gap-3">
            {institution.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={institution.logoUrl}
                alt=""
                className="size-12 rounded object-contain"
              />
            ) : (
              <span className="flex size-12 items-center justify-center rounded-full bg-surface-alt text-lg font-semibold">
                {institution.name.slice(0, 1)}
              </span>
            )}
            <div className="flex flex-col gap-0.5">
              <p className="text-lg font-semibold">{institution.name}</p>
              <p className="text-sm text-muted-foreground">
                Institution ID {institution.code}
              </p>
              {institution.address ? (
                <p className="max-w-xs text-sm text-muted-foreground">
                  {institution.address}
                </p>
              ) : null}
              {institution.phone || institution.email ? (
                <p className="text-sm text-muted-foreground">
                  {[institution.phone, institution.email]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col items-end gap-2 text-right">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Invoice
            </p>
            <p className="font-mono text-lg font-semibold">{invoice.number}</p>
            <Badge variant={meta.variant}>{meta.label}</Badge>
          </div>
        </header>

        <dl className="grid gap-x-8 gap-y-4 border-b border-border py-6 sm:grid-cols-3">
          <Field label="Issued">{formatDate(invoice.issuedAt)}</Field>
          <Field label="Due">
            {invoice.dueAt ? formatDate(invoice.dueAt) : "On receipt"}
          </Field>
          <Field label="Paid">
            {invoice.paidAt ? formatDate(invoice.paidAt) : "—"}
          </Field>
          <Field label="Plan">{subscription.plan.name}</Field>
          <Field label="Term">{subscription.plan.durationDays} days</Field>
          <Field label="Valid until">
            {formatDate(subscription.currentPeriodEnd)}
          </Field>
        </dl>

        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-medium tracking-wide text-muted-foreground uppercase">
              <th className="pt-6 pb-3 font-medium">Description</th>
              <th className="pt-6 pb-3 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-border/70">
              <td className="py-4">
                <p className="font-medium text-foreground">
                  {subscription.plan.name} yearly package
                </p>
                <p className="text-muted-foreground">
                  {periodStart ? `${formatDate(periodStart)} – ` : ""}
                  {formatDate(subscription.currentPeriodEnd)}
                </p>
              </td>
              <td className="py-4 text-right tabular-nums">
                {bdt(invoice.amountBdt)}
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr className="border-t border-border font-semibold text-foreground">
              <td className="py-4">Total</td>
              <td className="py-4 text-right tabular-nums">
                {bdt(invoice.amountBdt)}
              </td>
            </tr>
          </tfoot>
        </table>

        <section className="mt-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold">Payments</h2>
          {invoice.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No payment recorded against this invoice yet. The platform team
              records manual payments.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  <th className="py-2 font-medium">Method</th>
                  <th className="py-2 font-medium">Reference</th>
                  <th className="py-2 font-medium">Date</th>
                  <th className="py-2 text-right font-medium">Amount</th>
                  <th className="py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {invoice.payments.map((payment) => {
                  const state = PAYMENT_STATUS[payment.status];
                  return (
                    <tr key={payment.id} className="border-t border-border/70">
                      <td className="py-3">
                        {paymentProvider[payment.provider]}
                      </td>
                      <td className="py-3 font-mono text-xs">
                        {payment.transactionId ?? "—"}
                      </td>
                      <td className="py-3">
                        {formatDate(payment.paidAt ?? payment.createdAt)}
                      </td>
                      <td className="py-3 text-right tabular-nums">
                        {bdt(payment.amountBdt)}
                      </td>
                      <td className="py-3 text-right">
                        <Badge variant={state.variant}>{state.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        {invoice.notes ? (
          <section className="mt-6 flex flex-col gap-1">
            <h2 className="text-base font-semibold">Notes</h2>
            <p className="text-sm text-muted-foreground">{invoice.notes}</p>
          </section>
        ) : null}

        <footer className="mt-8 border-t border-border pt-4 text-xs text-muted-foreground">
          This invoice is generated by the {branding.name} platform on behalf
          of {institution.name}. Contact the platform team to correct billing
          details.
        </footer>
      </Card>
    </div>
  );
}
