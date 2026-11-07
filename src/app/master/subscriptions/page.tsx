import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, Plus } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field, FormGrid } from "@/components/master/form-fields";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";
import { db } from "@/lib/db";
import { bdt, dateFormat, subscriptionStatus } from "@/lib/master-labels";
import {
  extendSubscription,
  recordManualPayment,
  setSubscriptionStatus,
  startSubscription,
} from "@/lib/master-actions";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Subscriptions",
};

const STATUSES = ["TRIAL", "ACTIVE", "PAST_DUE", "EXPIRED", "CANCELLED"] as const;
type StatusKey = (typeof STATUSES)[number];

const FILTERS: { key: "ALL" | StatusKey; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "ACTIVE", label: "Paid" },
  { key: "TRIAL", label: "Trial" },
  { key: "PAST_DUE", label: "Past due" },
  { key: "EXPIRED", label: "Expired" },
  { key: "CANCELLED", label: "Cancelled" },
];

const DAY_MS = 86_400_000;

export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status: statusParam } = await searchParams;
  const activeFilter = (FILTERS.find((item) => item.key === statusParam) ??
    FILTERS[0]) as { key: "ALL" | StatusKey; label: string };

  const now = new Date();
  const in30Days = new Date(now.getTime() + 30 * DAY_MS);

  const [subscriptions, grouped, institutions, plans] = await Promise.all([
    db.subscription.findMany({
      where: activeFilter.key === "ALL" ? {} : { status: activeFilter.key },
      orderBy: { currentPeriodEnd: "asc" },
      take: 100,
      select: {
        id: true,
        status: true,
        startedAt: true,
        currentPeriodEnd: true,
        notes: true,
        institution: { select: { id: true, name: true, code: true } },
        plan: {
          select: { id: true, name: true, priceBdt: true, durationDays: true },
        },
      },
    }),
    db.subscription.groupBy({ by: ["status"], _count: { _all: true } }),
    db.institution.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true },
    }),
    db.plan.findMany({
      where: { isActive: true },
      orderBy: [{ priceBdt: "asc" }, { name: "asc" }],
      select: { id: true, name: true, priceBdt: true, durationDays: true },
    }),
  ]);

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

  const canStart = institutions.length > 0 && plans.length > 0;

  const startButton = canStart ? (
    <ActionDialog
      trigger={
        <Button>
          <Plus />
          New subscription
        </Button>
      }
      title="Start a subscription"
      description="Each institution runs one subscription at a time. Starting a new one replaces its billing record from today."
      action={startSubscription}
      submitLabel="Start subscription"
      wide
    >
      <FormGrid>
        <Field label="Institution" htmlFor="start-institution">
          <Select name="institutionId" defaultValue={institutions[0]?.id}>
            <SelectTrigger id="start-institution">
              <SelectValue placeholder="Choose an institution" />
            </SelectTrigger>
            <SelectContent>
              {institutions.map((institution) => (
                <SelectItem key={institution.id} value={institution.id}>
                  {institution.name} ({institution.code})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Plan" htmlFor="start-plan">
          <Select name="planId" defaultValue={plans[0]?.id}>
            <SelectTrigger id="start-plan">
              <SelectValue placeholder="Choose a plan" />
            </SelectTrigger>
            <SelectContent>
              {plans.map((plan) => (
                <SelectItem key={plan.id} value={plan.id}>
                  {plan.name} — {bdt(plan.priceBdt)} / {plan.durationDays}d
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Status" htmlFor="start-mode">
          <Select name="mode" defaultValue="TRIAL">
            <SelectTrigger id="start-mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="TRIAL">Trial</SelectItem>
              <SelectItem value="ACTIVE">Paid / active</SelectItem>
              <SelectItem value="PAST_DUE">Past due</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field
          label="Period length (days)"
          htmlFor="start-days"
          hint="Defaults to the plan's duration. Use the trial length for a trial."
        >
          <Input
            id="start-days"
            name="days"
            type="number"
            min={1}
            max={3650}
            defaultValue={plans[0]?.durationDays ?? 365}
            required
          />
        </Field>
        <Field
          label="Notes"
          htmlFor="start-notes"
          className="sm:col-span-2"
        >
          <Textarea
            id="start-notes"
            name="notes"
            rows={2}
            placeholder="Payment reference or anything the team should know."
          />
        </Field>
      </FormGrid>
    </ActionDialog>
  ) : (
    <Button disabled>
      <Plus />
      New subscription
    </Button>
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Subscriptions"
        description="Activate payments, extend trials and track renewals for every institution."
        actions={startButton}
      />

      {!canStart ? (
        <Card className="gap-1 p-4 text-sm text-muted-foreground">
          {institutions.length === 0
            ? "Add an institution before starting a subscription."
            : "Create an active plan before starting a subscription."}
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Paid & active" value={counts.ACTIVE} hint={`${total} total`} />
        <StatCard label="On trial" value={counts.TRIAL} />
        <StatCard label="Renewing in 30 days" value={renewingSoon} />
        <StatCard label="Needs attention" value={openPastDue} hint="Past due or expired" />
      </div>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-1 rounded-full bg-surface p-1">
        {FILTERS.map((filter) => {
          const isActive = filter.key === activeFilter.key;
          const count =
            filter.key === "ALL" ? total : counts[filter.key as StatusKey];
          return (
            <Link
              key={filter.key}
              href={
                filter.key === "ALL"
                  ? "/master/subscriptions"
                  : `/master/subscriptions?status=${filter.key}`
              }
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "rounded-full px-3.5 py-2 text-sm transition",
                isActive
                  ? "bg-white font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {filter.label}
              <span className="ml-1.5 text-xs tabular-nums opacity-60">{count}</span>
            </Link>
          );
        })}
      </nav>

      {subscriptions.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title={
            activeFilter.key === "ALL"
              ? "No subscriptions yet"
              : `No ${activeFilter.label.toLowerCase()} subscriptions`
          }
          description="Subscriptions appear here once an institution is onboarded onto a plan."
        />
      ) : (
        <Card className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Institution</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Period ends</TableHead>
                <TableHead>Days left</TableHead>
                <TableHead className="text-right">Actions</TableHead>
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
                      <p>{row.plan.name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {bdt(row.plan.priceBdt)} · {row.plan.durationDays}d
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {dateFormat.format(row.currentPeriodEnd)}
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "tabular-nums",
                          daysLeft < 0 && "text-destructive",
                          daysLeft >= 0 && daysLeft <= 14 && "text-warning",
                        )}
                      >
                        {daysLeft < 0 ? `${Math.abs(daysLeft)}d overdue` : `${daysLeft}d`}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        <ActionDialog
                          trigger={
                            <Button variant="ghost" size="sm">
                              Extend
                            </Button>
                          }
                          title={`Extend ${row.institution.name}`}
                          description="Days are added from the current period end, or from today if it already lapsed."
                          action={extendSubscription}
                          submitLabel="Extend period"
                        >
                          <input type="hidden" name="subscriptionId" value={row.id} />
                          <Field label="Days to add" htmlFor={`extend-${row.id}`}>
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
                            <Button variant="ghost" size="sm">
                              Status
                            </Button>
                          }
                          title={`Change status for ${row.institution.name}`}
                          description="Expiring or cancelling a subscription closes access at the end of today."
                          action={setSubscriptionStatus}
                          submitLabel="Update status"
                        >
                          <input type="hidden" name="subscriptionId" value={row.id} />
                          <Field label="Status" htmlFor={`status-${row.id}`}>
                            <Select name="status" defaultValue={row.status}>
                              <SelectTrigger id={`status-${row.id}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {STATUSES.map((value) => (
                                  <SelectItem key={value} value={value}>
                                    {subscriptionStatus[value].label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </Field>
                        </ActionDialog>

                        <ActionDialog
                          trigger={
                            <Button variant="ghost" size="sm">
                              Payment
                            </Button>
                          }
                          title={`Record a payment from ${row.institution.name}`}
                          description="Records a paid invoice and optionally pushes the period end forward."
                          action={recordManualPayment}
                          submitLabel="Record payment"
                          wide
                        >
                          <input type="hidden" name="institutionId" value={row.institution.id} />
                          <input type="hidden" name="subscriptionId" value={row.id} />
                          <FormGrid>
                            <Field label="Amount received (BDT)" htmlFor={`amount-${row.id}`}>
                              <Input
                                id={`amount-${row.id}`}
                                name="amountBdt"
                                type="number"
                                min={1}
                                defaultValue={row.plan.priceBdt}
                                required
                              />
                            </Field>
                            <Field label="Extend by (days)" htmlFor={`pay-extend-${row.id}`}>
                              <Input
                                id={`pay-extend-${row.id}`}
                                name="extendDays"
                                type="number"
                                min={0}
                                max={3650}
                                defaultValue={row.plan.durationDays}
                              />
                            </Field>
                            <Field label="Transaction ID" htmlFor={`txn-${row.id}`}>
                              <Input
                                id={`txn-${row.id}`}
                                name="transactionId"
                                placeholder="bKash / bank reference"
                              />
                            </Field>
                            <Field label="Notes" htmlFor={`pay-notes-${row.id}`}>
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
        </Card>
      )}
    </div>
  );
}
