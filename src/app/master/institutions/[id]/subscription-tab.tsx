import { CircleDollarSign, Repeat, Settings2 } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { db } from "@/lib/db";
import {
  bdt,
  invoiceStatus,
  paymentProvider,
  subscriptionStatus,
} from "@/lib/master-labels";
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
import { loadPlanPricingConfig } from "@/lib/plan-pricing-server";
import { AddLimitsDialog } from "./add-limits-dialog";
import { GiveTrialDialog } from "./give-trial-dialog";
import {
  GrantCreditsDialog,
  ModularSubscriptionDialog,
  type ClassWithSubjects,
} from "./modular-subscription-dialog";
import {
  PendingPurchasesCard,
  type PendingPurchaseRow,
} from "./pending-purchases-card";

function daysLeft(end: Date) {
  const diff = end.getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / 86_400_000));
}

export async function SubscriptionTab({
  institutionId,
  institutionName,
}: {
  institutionId: string;
  institutionName: string;
}) {
  const t = await getT();
  const locale = await getLocale();
  const [subscriptions, invoices, payments, pricingConfig, institutionRow, classRows] =
    await Promise.all([
      db.subscription.findMany({
        where: { institutionId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          startedAt: true,
          trialEndsAt: true,
          currentPeriodStart: true,
          currentPeriodEnd: true,
          cancelAtPeriodEnd: true,
          entitlements: true,
          notes: true,
          plan: { select: { name: true, priceBdt: true, durationDays: true } },
        },
      }),
      db.invoice.findMany({
        where: { institutionId },
        orderBy: { issuedAt: "desc" },
        take: 10,
        select: {
          id: true,
          number: true,
          amountBdt: true,
          status: true,
          issuedAt: true,
          paidAt: true,
        },
      }),
      db.payment.findMany({
        where: { institutionId },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          provider: true,
          status: true,
          amountBdt: true,
          paidAt: true,
          transactionId: true,
          createdAt: true,
          metadata: true,
        },
      }),
      loadPlanPricingConfig(),
      db.institution.findUnique({
        where: { id: institutionId },
        select: { paperCredits: true, email: true },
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

  const classesWithSubjects: ClassWithSubjects[] = classRows.map((c) => ({
    id: c.id,
    name: c.name,
    level: c.level,
    subjects: c.subjects.map((cs) => cs.subject),
  }));
  const paperCredits = institutionRow?.paperCredits ?? 0;

  const current = subscriptions[0] ?? null;
  const currentStatus = current ? subscriptionStatus[current.status] : null;
  const currentEntitlements = current ? parseEntitlements(current.entitlements) : null;
  const rawCurrentEnt =
    current?.entitlements &&
    typeof current.entitlements === "object" &&
    !Array.isArray(current.entitlements)
      ? (current.entitlements as Record<string, unknown>)
      : {};
  const currentBonusPapers =
    currentEntitlements?.bonusPapers ??
    (typeof rawCurrentEnt.bonusPapers === "number" && rawCurrentEnt.bonusPapers > 0
      ? Math.floor(rawCurrentEnt.bonusPapers)
      : 0);
  const currentBonusScans =
    currentEntitlements?.bonusScans ??
    (typeof rawCurrentEnt.bonusScans === "number" && rawCurrentEnt.bonusScans > 0
      ? Math.floor(rawCurrentEnt.bonusScans)
      : 0);
  const pendingPurchases: PendingPurchaseRow[] = payments
    .filter((p) => {
      if (p.status !== "PENDING") return false;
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
    }));

  return (
    <div className="flex flex-col gap-4">
      <PendingPurchasesCard rows={pendingPurchases} />
      <Card className="gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-xl font-medium">{t("Subscription")}</h2>
            {current && currentStatus ? (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={currentStatus.variant}>{t(currentStatus.label)}</Badge>
                <span className="text-sm">
                  {t("{plan} · {price} per {count} days", {
                    plan: current.plan.name,
                    price: bdt(current.plan.priceBdt),
                    count: current.plan.durationDays,
                  })}
                </span>
                {current.cancelAtPeriodEnd ? (
                  <Badge variant="muted">{t("Cancels at period end")}</Badge>
                ) : null}
                {currentEntitlements ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Badge variant="brand">
                      {currentEntitlements.mode === "BUNDLE"
                        ? `${PLAN_TIER_LABEL[currentEntitlements.tier ?? "STANDARD"]} · ${(currentEntitlements.classGroups ?? []).map((g) => CLASS_GROUP_LABEL[g]).join(", ") || t("No groups")}`
                        : t("Custom: {classes} classes · {subjects} subjects", {
                            classes: currentEntitlements.allowedClassIds?.length ?? 0,
                            subjects: currentEntitlements.allowedSubjects?.length ?? 0,
                          })}
                    </Badge>
                    <Badge variant={currentEntitlements.resultCardEnabled ? "success" : "muted"}>
                      {currentEntitlements.resultCardEnabled
                        ? t("Result Card: Enabled")
                        : t("Result Card: Locked")}
                    </Badge>
                    <Badge variant={currentEntitlements.attendanceEnabled ? "success" : "muted"}>
                      {currentEntitlements.attendanceEnabled
                        ? t("Attendance: Enabled")
                        : t("Attendance: Locked")}
                    </Badge>
                    {currentEntitlements.trialPaperLimit !== undefined ? (
                      <Badge variant="outline">
                        Papers:{" "}
                        {currentEntitlements.trialPaperLimit === null
                          ? "Unlimited"
                          : currentEntitlements.trialPaperLimit}
                      </Badge>
                    ) : null}
                    {currentEntitlements.trialScanLimit !== undefined ||
                    currentEntitlements.aiScanEnabled === false ? (
                      <Badge variant="outline">
                        AI Scans:{" "}
                        {currentEntitlements.aiScanEnabled === false
                          ? "Locked"
                          : currentEntitlements.trialScanLimit === null
                            ? "Unlimited"
                            : currentEntitlements.trialScanLimit}
                      </Badge>
                    ) : null}
                    {currentEntitlements.answerSheetEnabled === false ? (
                      <Badge variant="muted">Answer Sheets: Locked</Badge>
                    ) : null}
                    {currentEntitlements.autoGenerateEnabled === false ? (
                      <Badge variant="muted">Auto Generate: Locked</Badge>
                    ) : null}
                    {currentBonusPapers > 0 ? (
                      <Badge variant="success">
                        +{currentBonusPapers} Bonus Papers
                      </Badge>
                    ) : null}
                    {currentBonusScans > 0 ? (
                      <Badge variant="success">
                        +{currentBonusScans} Bonus AI Scans
                      </Badge>
                    ) : null}
                  </div>
                ) : currentBonusPapers > 0 || currentBonusScans > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {currentBonusPapers > 0 ? (
                      <Badge variant="success">
                        +{currentBonusPapers} Bonus Papers
                      </Badge>
                    ) : null}
                    {currentBonusScans > 0 ? (
                      <Badge variant="success">
                        +{currentBonusScans} Bonus AI Scans
                      </Badge>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("No subscription yet. Start a trial or a paid period.")}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AddLimitsDialog
              institutionId={institutionId}
              institutionName={institutionName}
              institutionEmail={institutionRow?.email ?? null}
              currentBonusPapers={currentBonusPapers}
              currentBonusScans={currentBonusScans}
              disabled={!current || current.status === "EXPIRED"}
            />
            <GiveTrialDialog
              institutionId={institutionId}
              institutionName={institutionName}
              institutionEmail={institutionRow?.email ?? null}
              pricingConfig={pricingConfig}
              classes={classesWithSubjects}
              initialEntitlements={currentEntitlements}
            />
            <ModularSubscriptionDialog
              institutionId={institutionId}
              institutionName={institutionName}
              pricingConfig={pricingConfig}
              classes={classesWithSubjects}
              initialEntitlements={currentEntitlements}
            />
            <GrantCreditsDialog
              institutionId={institutionId}
              perSetPriceBdt={pricingConfig.perSetQuestionPriceBdt}
              currentCredits={paperCredits}
            />
          </div>
        </div>

        {current ? (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-2xl bg-surface px-4 py-3">
                <p className="text-xs tracking-wide text-muted-foreground uppercase">
                  {t("Period start")}
                </p>
                <p className="text-sm font-medium">
                  {formatDate(locale, current.currentPeriodStart ?? current.startedAt)}
                </p>
              </div>
              <div className="rounded-2xl bg-surface px-4 py-3">
                <p className="text-xs tracking-wide text-muted-foreground uppercase">
                  {t("Period end")}
                </p>
                <p className="text-sm font-medium">
                  {formatDate(locale, current.currentPeriodEnd)}
                </p>
              </div>
              <div className="rounded-2xl bg-surface px-4 py-3">
                <p className="text-xs tracking-wide text-muted-foreground uppercase">
                  {t("Days left")}
                </p>
                <p className="text-sm font-medium tabular-nums">
                  {daysLeft(current.currentPeriodEnd)}
                </p>
              </div>
              <div className="rounded-2xl bg-surface px-4 py-3">
                <p className="text-xs tracking-wide text-muted-foreground uppercase">
                  {t("Trial ends")}
                </p>
                <p className="text-sm font-medium">
                  {current.trialEndsAt ? formatDate(locale, current.trialEndsAt) : "—"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <ActionDialog
                trigger={
                  <Button variant="outline">
                    <Repeat />
                    {t("Extend")}
                  </Button>
                }
                title={t("Extend {name} by days", { name: institutionName })}
                action={extendSubscription}
                submitLabel={t("Extend period")}
              >
                <input type="hidden" name="subscriptionId" value={current.id} />
                <Field
                  label={t("Extra days")}
                  htmlFor="extend-days"
                  hint={t("Added to the current period end, or to today if it has already lapsed.")}
                >
                  <Input
                    id="extend-days"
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
                  <Button variant="outline">
                    <Settings2 />
                    {t("Change status")}
                  </Button>
                }
                title={t("Change subscription status")}
                action={setSubscriptionStatus}
                submitLabel={t("Save status")}
              >
                <input type="hidden" name="subscriptionId" value={current.id} />
                <Field label={t("Status")} htmlFor="status-value">
                  <Select name="status" defaultValue={current.status}>
                    <SelectTrigger id="status-value">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="TRIAL">{t("Trial")}</SelectItem>
                      <SelectItem value="ACTIVE">{t("Paid / active")}</SelectItem>
                      <SelectItem value="PAST_DUE">{t("Past due")}</SelectItem>
                      <SelectItem value="EXPIRED">{t("Expired")}</SelectItem>
                      <SelectItem value="CANCELLED">{t("Cancelled")}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </ActionDialog>

              <ActionDialog
                trigger={
                  <Button>
                    <CircleDollarSign />
                    {t("Record payment")}
                  </Button>
                }
                title={t("Record a manual payment")}
                description={t("Creates a paid invoice and a manual payment entry. Pending PipraPay integration uses the same records.")}
                action={recordManualPayment}
                submitLabel={t("Record payment")}
                wide
              >
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="subscriptionId" value={current.id} />
                <FormGrid>
                  <Field label={t("Amount (BDT)")} htmlFor="payment-amount">
                    <Input
                      id="payment-amount"
                      name="amountBdt"
                      type="number"
                      min={1}
                      defaultValue={current.plan.priceBdt}
                      required
                    />
                  </Field>
                  <Field label={t("Transaction ID")} htmlFor="payment-txid">
                    <Input
                      id="payment-txid"
                      name="transactionId"
                      placeholder={t("bKash / bank reference")}
                    />
                  </Field>
                  <Field
                    label={t("Extend by days")}
                    htmlFor="payment-extend"
                    hint={t("0 keeps the current period unchanged.")}
                  >
                    <Input
                      id="payment-extend"
                      name="extendDays"
                      type="number"
                      min={0}
                      max={3650}
                      defaultValue={current.plan.durationDays}
                    />
                  </Field>
                  <Field label={t("Notes")} htmlFor="payment-notes">
                    <Input id="payment-notes" name="notes" placeholder={t("Optional")} />
                  </Field>
                </FormGrid>
              </ActionDialog>
            </div>
          </>
        ) : null}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="gap-3 p-5">
          <h2 className="text-xl font-medium">{t("Invoices")}</h2>
          {invoices.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">{t("No invoices yet.")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t("Number")}</TableHead>
                  <TableHead>{t("Status")}</TableHead>
                  <TableHead>{t("Issued")}</TableHead>
                  <TableHead className="text-right">{t("Amount")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.map((invoice) => {
                  const status = invoiceStatus[invoice.status];
                  return (
                    <TableRow key={invoice.id}>
                      <TableCell className="font-medium">{invoice.number}</TableCell>
                      <TableCell>
                        <Badge variant={status.variant}>{t(status.label)}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {formatDate(locale, invoice.issuedAt)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {bdt(invoice.amountBdt)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>

        <Card className="gap-3 p-5">
          <h2 className="text-xl font-medium">{t("Payments")}</h2>
          {payments.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">{t("No payments recorded.")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t("Date")}</TableHead>
                  <TableHead>{t("Provider")}</TableHead>
                  <TableHead>{t("Reference")}</TableHead>
                  <TableHead className="text-right">{t("Amount")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell className="text-xs">
                      {formatDate(locale, payment.paidAt ?? new Date())}
                    </TableCell>
                    <TableCell>{t(paymentProvider[payment.provider])}</TableCell>
                    <TableCell className="text-xs">
                      {payment.transactionId ?? "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {bdt(payment.amountBdt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      </div>

      {subscriptions.length > 1 ? (
        <Card className="gap-3 p-5">
          <h2 className="text-xl font-medium">{t("Subscription history")}</h2>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("Plan")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead>{t("Started")}</TableHead>
                <TableHead>{t("Period end")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {subscriptions.map((subscription) => {
                const status = subscriptionStatus[subscription.status];
                return (
                  <TableRow key={subscription.id}>
                    <TableCell>{subscription.plan.name}</TableCell>
                    <TableCell>
                      <Badge variant={status.variant}>{t(status.label)}</Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      {formatDate(locale, subscription.startedAt)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {formatDate(locale, subscription.currentPeriodEnd)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      ) : null}
    </div>
  );
}
