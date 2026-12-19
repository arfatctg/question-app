import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { getBranding } from "@/lib/branding";
import { db } from "@/lib/db";
import { bdt, invoiceStatus, paymentProvider } from "@/lib/master-labels";
import {
  CLASS_GROUP_LABEL,
  parseEntitlements,
  PLAN_TIER_LABEL,
} from "@/lib/plan-pricing";
import { PERMISSIONS } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/tenant";
import { PrintInvoiceButton } from "./print-button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Invoice") };
}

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
  const [t, locale] = await Promise.all([getT(), getLocale()]);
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
          entitlements: true,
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
  const ent = parseEntitlements(subscription.entitlements);
  const planDisplayName = ent
    ? ent.mode === "BUNDLE"
      ? `${PLAN_TIER_LABEL[ent.tier ?? "STANDARD"]} · ${(ent.classGroups ?? []).map((g) => CLASS_GROUP_LABEL[g]).join(", ")}${ent.resultCardEnabled ? ` + ${t("Result Card")}` : ""}`
      : `${t("Custom ({classes} classes, {subjects} subjects)", {
          classes: ent.allowedClassIds?.length ?? 0,
          subjects: ent.allowedSubjects?.length ?? 0,
        })}${ent.resultCardEnabled ? ` + ${t("Result Card")}` : ""}`
    : subscription.plan.name;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href="/settings/subscription"
          className="inline-flex w-fit items-center gap-2 text-sm font-medium text-muted-foreground transition hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {t("Subscription")}
        </Link>
        <PrintInvoiceButton />
      </div>

      <div className="mx-auto w-full max-w-3xl rounded-2xl border border-border/80 bg-white p-8 shadow-sm print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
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
                {t("Institution ID {code}", { code: institution.code })}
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
              {t("Invoice")}
            </p>
            <p className="font-mono text-lg font-semibold">{invoice.number}</p>
            <Badge variant={meta.variant}>{t.text(meta.label)}</Badge>
          </div>
        </header>

        <dl className="grid gap-x-8 gap-y-4 border-b border-border py-6 sm:grid-cols-3">
          <Field label={t("Issued")}>
            {formatDate(locale, invoice.issuedAt)}
          </Field>
          <Field label={t("Due")}>
            {invoice.dueAt ? formatDate(locale, invoice.dueAt) : t("On receipt")}
          </Field>
          <Field label={t("Paid")}>
            {invoice.paidAt ? formatDate(locale, invoice.paidAt) : "—"}
          </Field>
          <Field label={t("Plan")}>{planDisplayName}</Field>
          <Field label={t("Term")}>
            {t.plural(subscription.plan.durationDays, {
              one: "{count} day",
              other: "{count} days",
            })}
          </Field>
          <Field label={t("Valid until")}>
            {formatDate(locale, subscription.currentPeriodEnd)}
          </Field>
        </dl>

        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-medium tracking-wide text-muted-foreground uppercase">
              <th className="pt-6 pb-3 font-medium">{t("Description")}</th>
              <th className="pt-6 pb-3 text-right font-medium">
                {t("Amount")}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-border/70">
              <td className="py-4">
                <p className="font-medium text-foreground">
                  {t("{plan} yearly package", {
                    plan: planDisplayName,
                  })}
                </p>
                <p className="text-muted-foreground">
                  {periodStart
                    ? `${formatDate(locale, periodStart)} – `
                    : ""}
                  {formatDate(locale, subscription.currentPeriodEnd)}
                </p>
              </td>
              <td className="py-4 text-right tabular-nums">
                {bdt(invoice.amountBdt)}
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr className="border-t border-border font-semibold text-foreground">
              <td className="py-4">{t("Total")}</td>
              <td className="py-4 text-right tabular-nums">
                {bdt(invoice.amountBdt)}
              </td>
            </tr>
          </tfoot>
        </table>

        <section className="mt-6 flex flex-col gap-3">
          <h2 className="text-base font-semibold">{t("Payments")}</h2>
          {invoice.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t(
                "No payment recorded against this invoice yet. The platform team records manual payments.",
              )}
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  <th className="py-2 font-medium">{t("Method")}</th>
                  <th className="py-2 font-medium">{t("Reference")}</th>
                  <th className="py-2 font-medium">{t("Date")}</th>
                  <th className="py-2 text-right font-medium">
                    {t("Amount")}
                  </th>
                  <th className="py-2 text-right font-medium">
                    {t("Status")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {invoice.payments.map((payment) => {
                  const state = PAYMENT_STATUS[payment.status];
                  return (
                    <tr key={payment.id} className="border-t border-border/70">
                      <td className="py-3">
                        {t.text(paymentProvider[payment.provider])}
                      </td>
                      <td className="py-3 font-mono text-xs">
                        {payment.transactionId ?? "—"}
                      </td>
                      <td className="py-3">
                        {formatDate(
                          locale,
                          payment.paidAt ?? payment.createdAt,
                        )}
                      </td>
                      <td className="py-3 text-right tabular-nums">
                        {bdt(payment.amountBdt)}
                      </td>
                      <td className="py-3 text-right">
                        <Badge variant={state.variant}>
                          {t.text(state.label)}
                        </Badge>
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
            <h2 className="text-base font-semibold">{t("Notes")}</h2>
            <p className="text-sm text-muted-foreground">{invoice.notes}</p>
          </section>
        ) : null}

        <footer className="mt-8 border-t border-border pt-4 text-xs text-muted-foreground">
          {t(
            "This invoice is generated by the {platform} platform on behalf of {institution}. Contact the platform team to correct billing details.",
            { platform: branding.name, institution: institution.name },
          )}
        </footer>
      </div>
    </div>
  );
}
