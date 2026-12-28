import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Search,
  X,
} from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import type { MessageKey } from "@/i18n/translate";
import { db } from "@/lib/db";
import { bdt, subscriptionStatus } from "@/lib/master-labels";
import {
  extendSubscription,
  recordManualPayment,
  setSubscriptionStatus,
} from "@/lib/master-actions";
import {
  CLASS_GROUP_LABEL,
  parseEntitlements,
  PLAN_TIER_LABEL,
} from "@/lib/plan-pricing";
import {
  PendingPurchasesCard,
  type PendingPurchaseRow,
} from "@/app/master/institutions/[id]/pending-purchases-card";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Subscriptions") };
}

const STATUSES = ["TRIAL", "ACTIVE", "PAST_DUE", "EXPIRED", "CANCELLED"] as const;
type StatusKey = (typeof STATUSES)[number];

const FILTERS: { key: "ALL" | StatusKey; label: MessageKey }[] = [
  { key: "ALL", label: "All" },
  { key: "ACTIVE", label: "Paid" },
  { key: "TRIAL", label: "Trial" },
  { key: "PAST_DUE", label: "Past due" },
  { key: "EXPIRED", label: "Expired" },
  { key: "CANCELLED", label: "Cancelled" },
];

const DAY_MS = 86_400_000;
const PAGE_SIZE = 20;

function subscriptionsHref(params: {
  status?: string;
  q?: string;
  page?: number;
}) {
  const sp = new URLSearchParams();
  if (params.status && params.status !== "ALL") sp.set("status", params.status);
  if (params.q) sp.set("q", params.q);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return qs ? `/master/subscriptions?${qs}` : "/master/subscriptions";
}

export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const t = await getT();
  const locale = await getLocale();
  const { status: statusParam, q: qParam, page: pageParam } = await searchParams;
  const activeFilter = (FILTERS.find((item) => item.key === statusParam) ??
    FILTERS[0]) as { key: "ALL" | StatusKey; label: MessageKey };
  const q = (qParam ?? "").trim();
  const requestedPage = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);

  const now = new Date();
  const in30Days = new Date(now.getTime() + 30 * DAY_MS);

  const where = {
    ...(activeFilter.key === "ALL" ? {} : { status: activeFilter.key }),
    ...(q
      ? {
          institution: {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { code: { contains: q, mode: "insensitive" as const } },
            ],
          },
        }
      : {}),
  };

  const filteredTotal = await db.subscription.count({ where });
  const totalPages = Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE));
  const currentPage = Math.min(requestedPage, totalPages);

  const [subscriptions, grouped, pendingPayments] = await Promise.all([
    db.subscription.findMany({
      where,
      orderBy: { currentPeriodEnd: "asc" },
      skip: (currentPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        status: true,
        startedAt: true,
        currentPeriodEnd: true,
        entitlements: true,
        notes: true,
        institution: { select: { id: true, name: true, code: true } },
        plan: {
          select: { id: true, name: true, priceBdt: true, durationDays: true },
        },
        invoices: {
          orderBy: { issuedAt: "desc" },
          take: 1,
          select: { amountBdt: true },
        },
      },
    }),
    db.subscription.groupBy({ by: ["status"], _count: { _all: true } }),
    db.payment.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        amountBdt: true,
        transactionId: true,
        createdAt: true,
        metadata: true,
        institution: { select: { id: true, name: true, code: true } },
      },
    }),
  ]);

  const pendingPurchases: PendingPurchaseRow[] = pendingPayments
    .filter((p) => {
      const meta =
        p.metadata && typeof p.metadata === "object"
          ? (p.metadata as Record<string, unknown>)
          : {};
      return meta.purchaseKind === "PLAN" || meta.purchaseKind === "CREDITS";
    })
    .map((p) => ({
      id: p.id,
      amountBdt: p.amountBdt,
      transactionId: p.transactionId,
      createdAt: p.createdAt.toISOString(),
      metadata: p.metadata,
      institution: p.institution,
    }));

  const counts = { TRIAL: 0, ACTIVE: 0, PAST_DUE: 0, EXPIRED: 0, CANCELLED: 0 };
  for (const row of grouped) counts[row.status] = row._count._all;
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);

  const [renewingSoon, openPastDue] = await Promise.all([
    db.subscription.count({
      where: {
        status: { in: ["ACTIVE", "TRIAL"] },
        currentPeriodEnd: { gte: now, lte: in30Days },
      },
    }),
    db.subscription.count({
      where: { status: { in: ["PAST_DUE", "EXPIRED"] } },
    }),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Subscriptions")}
        description={t("Activate payments, extend trials and track renewals for every institution.")}
      />

      <PendingPurchasesCard rows={pendingPurchases} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-white px-4 py-3 shadow-xs">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="size-4.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">
              {t("Paid & active")}
            </p>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold tracking-tight tabular-nums">
                {counts.ACTIVE}
              </span>
              <span className="text-xs text-muted-foreground">
                {t("{count} total", { count: total })}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-white px-4 py-3 shadow-xs">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand">
            <Clock className="size-4.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">
              {t("On trial")}
            </p>
            <p className="text-xl font-bold tracking-tight tabular-nums">
              {counts.TRIAL}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-white px-4 py-3 shadow-xs">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
            <CalendarClock className="size-4.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">
              {t("Renewing in 30 days")}
            </p>
            <p className="text-xl font-bold tracking-tight tabular-nums">
              {renewingSoon}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-white px-4 py-3 shadow-xs">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
            <AlertTriangle className="size-4.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">
              {t("Needs attention")}
            </p>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold tracking-tight tabular-nums">
                {openPastDue}
              </span>
              <span className="text-xs text-muted-foreground">
                {t("Past due or expired")}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          aria-label={t("Filter by status")}
          className="flex w-fit flex-wrap gap-1 rounded-xl border border-border/70 bg-muted/40 p-1"
        >
          {FILTERS.map((filter) => {
            const isActive = filter.key === activeFilter.key;
            const count =
              filter.key === "ALL" ? total : counts[filter.key as StatusKey];
            return (
              <Link
                key={filter.key}
                href={subscriptionsHref({ status: filter.key, q })}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "rounded-lg px-3.5 py-1.5 text-sm transition",
                  isActive
                    ? "bg-white font-medium text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(filter.label)}
                <span className="ml-1.5 text-xs tabular-nums opacity-60">{count}</span>
              </Link>
            );
          })}
        </nav>

        <form
          method="GET"
          action="/master/subscriptions"
          className="flex w-full items-center gap-2 sm:w-auto"
        >
          {activeFilter.key !== "ALL" ? (
            <input type="hidden" name="status" value={activeFilter.key} />
          ) : null}
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              name="q"
              defaultValue={q}
              placeholder={t("Search by institution or code…")}
              className="h-9 rounded-xl bg-white pl-9 pr-8 text-sm"
            />
            {q ? (
              <Link
                href={subscriptionsHref({ status: activeFilter.key })}
                aria-label={t("Clear search")}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </Link>
            ) : null}
          </div>
          <Button type="submit" variant="outline" size="sm" className="h-9 rounded-xl">
            {t("Search")}
          </Button>
        </form>
      </div>

      {subscriptions.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title={t(
            ({
              ALL: "No subscriptions yet",
              ACTIVE: "No paid subscriptions",
              TRIAL: "No trial subscriptions",
              PAST_DUE: "No past due subscriptions",
              EXPIRED: "No expired subscriptions",
              CANCELLED: "No cancelled subscriptions",
            } as const satisfies Record<"ALL" | StatusKey, MessageKey>)[
              activeFilter.key
            ],
          )}
          description={t("Subscriptions appear here once an institution is onboarded onto a plan.")}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border/80 bg-white shadow-xs">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/30 hover:bg-muted/30">
                <TableHead>{t("Institution")}</TableHead>
                <TableHead>{t("Plan")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead>{t("Period ends")}</TableHead>
                <TableHead>{t("Days left")}</TableHead>
                <TableHead className="text-right">{t("Actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {subscriptions.map((row) => {
                const daysLeft = Math.ceil(
                  (row.currentPeriodEnd.getTime() - now.getTime()) / DAY_MS,
                );
                const badge = subscriptionStatus[row.status];
                return (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Link
                        href={`/master/institutions/${row.institution.id}?tab=subscription`}
                        className="font-medium hover:underline"
                      >
                        {row.institution.name}
                      </Link>
                      <p className="font-mono text-xs text-muted-foreground">
                        {row.institution.code}
                      </p>
                    </TableCell>
                    <TableCell>
                      {(() => {
                        const ent = parseEntitlements(row.entitlements);
                        const addOnSuffix = ent
                          ? `${ent.resultCardEnabled ? ` + ${t("Result Card")}` : ""}${ent.attendanceEnabled ? ` + ${t("Attendance")}` : ""}`
                          : "";
                        const planLabel = ent
                          ? ent.mode === "BUNDLE"
                            ? `${PLAN_TIER_LABEL[ent.tier ?? "STANDARD"]} · ${(ent.classGroups ?? []).map((g) => CLASS_GROUP_LABEL[g]).join(", ")}${addOnSuffix}`
                            : `${t("Custom ({classes} classes, {subjects} subjects)", {
                                classes: ent.allowedClassIds?.length ?? 0,
                                subjects: ent.allowedSubjects?.length ?? 0,
                              })}${addOnSuffix}`
                          : row.plan.name;
                        const price =
                          row.plan.priceBdt > 0
                            ? row.plan.priceBdt
                            : (row.invoices[0]?.amountBdt ?? 0);
                        return (
                          <>
                            <p>{planLabel}</p>
                            <p className="text-xs text-muted-foreground tabular-nums">
                              {t("{price} · {days}d", {
                                price: bdt(price),
                                days: row.plan.durationDays,
                              })}
                            </p>
                          </>
                        );
                      })()}
                    </TableCell>
                    <TableCell>
                      <Badge variant={badge.variant}>{t(badge.label)}</Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatDate(locale, row.currentPeriodEnd)}
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "tabular-nums",
                          daysLeft < 0 && "text-destructive",
                          daysLeft >= 0 && daysLeft <= 14 && "text-warning",
                        )}
                      >
                        {daysLeft < 0
                          ? t("{count}d overdue", { count: Math.abs(daysLeft) })
                          : t("{count}d", { count: daysLeft })}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <ActionDialog
                          trigger={
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 rounded-lg px-2.5 text-xs"
                            >
                              {t("Extend")}
                            </Button>
                          }
                          title={t("Extend {name}", { name: row.institution.name })}
                          description={t("Days are added from the current period end, or from today if it already lapsed.")}
                          action={extendSubscription}
                          submitLabel={t("Extend period")}
                        >
                          <input type="hidden" name="subscriptionId" value={row.id} />
                          <Field label={t("Days to add")} htmlFor={`extend-${row.id}`}>
                            <Input
                              id={`extend-${row.id}`}
                              name="days"
                              type="number"
                              min={1}
                              max={3650}
                              defaultValue={30}
                              required
                            />
                          </Field>
                        </ActionDialog>

                        <ActionDialog
                          trigger={
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 rounded-lg px-2.5 text-xs"
                            >
                              {t("Status")}
                            </Button>
                          }
                          title={t("Change status for {name}", { name: row.institution.name })}
                          description={t("Expiring or cancelling a subscription closes access at the end of today.")}
                          action={setSubscriptionStatus}
                          submitLabel={t("Update status")}
                        >
                          <input type="hidden" name="subscriptionId" value={row.id} />
                          <Field label={t("Status")} htmlFor={`status-${row.id}`}>
                            <Select name="status" defaultValue={row.status}>
                              <SelectTrigger id={`status-${row.id}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {STATUSES.map((value) => (
                                  <SelectItem key={value} value={value}>
                                    {t(subscriptionStatus[value].label)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </Field>
                        </ActionDialog>

                        <ActionDialog
                          trigger={
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 rounded-lg px-2.5 text-xs"
                            >
                              {t("Payment")}
                            </Button>
                          }
                          title={t("Record a payment from {name}", { name: row.institution.name })}
                          description={t("Records a paid invoice and optionally pushes the period end forward.")}
                          action={recordManualPayment}
                          submitLabel={t("Record payment")}
                          wide
                        >
                          <input type="hidden" name="institutionId" value={row.institution.id} />
                          <input type="hidden" name="subscriptionId" value={row.id} />
                          <FormGrid>
                            <Field label={t("Amount received (BDT)")} htmlFor={`amount-${row.id}`}>
                              <Input
                                id={`amount-${row.id}`}
                                name="amountBdt"
                                type="number"
                                min={1}
                                defaultValue={row.plan.priceBdt}
                                required
                              />
                            </Field>
                            <Field label={t("Extend by (days)")} htmlFor={`pay-extend-${row.id}`}>
                              <Input
                                id={`pay-extend-${row.id}`}
                                name="extendDays"
                                type="number"
                                min={0}
                                max={3650}
                                defaultValue={row.plan.durationDays}
                              />
                            </Field>
                            <Field label={t("Transaction ID")} htmlFor={`txn-${row.id}`}>
                              <Input
                                id={`txn-${row.id}`}
                                name="transactionId"
                                placeholder={t("bKash / bank reference")}
                              />
                            </Field>
                            <Field label={t("Notes")} htmlFor={`pay-notes-${row.id}`}>
                              <Input id={`pay-notes-${row.id}`} name="notes" />
                            </Field>
                          </FormGrid>
                        </ActionDialog>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {filteredTotal > PAGE_SIZE ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-4 py-3 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {t("Showing {from}–{to} of {total}", {
                  from: (currentPage - 1) * PAGE_SIZE + 1,
                  to: Math.min(currentPage * PAGE_SIZE, filteredTotal),
                  total: filteredTotal,
                })}
              </span>
              <div className="flex items-center gap-1.5">
                {currentPage > 1 ? (
                  <Button asChild variant="outline" size="sm" className="h-7 rounded-lg px-2.5 text-xs">
                    <Link
                      href={subscriptionsHref({
                        status: activeFilter.key,
                        q,
                        page: currentPage - 1,
                      })}
                    >
                      <ChevronLeft className="size-3.5" />
                      {t("Previous")}
                    </Link>
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" disabled className="h-7 rounded-lg px-2.5 text-xs">
                    <ChevronLeft className="size-3.5" />
                    {t("Previous")}
                  </Button>
                )}
                <span className="px-2 font-medium text-foreground tabular-nums">
                  {currentPage} / {totalPages}
                </span>
                {currentPage < totalPages ? (
                  <Button asChild variant="outline" size="sm" className="h-7 rounded-lg px-2.5 text-xs">
                    <Link
                      href={subscriptionsHref({
                        status: activeFilter.key,
                        q,
                        page: currentPage + 1,
                      })}
                    >
                      {t("Next")}
                      <ChevronRight className="size-3.5" />
                    </Link>
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" disabled className="h-7 rounded-lg px-2.5 text-xs">
                    {t("Next")}
                    <ChevronRight className="size-3.5" />
                  </Button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
