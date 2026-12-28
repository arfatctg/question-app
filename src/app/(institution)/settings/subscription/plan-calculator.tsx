"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Calculator, CreditCard, Loader2, Send, Ticket } from "lucide-react";
import { toast } from "sonner";
import { RegisterForm } from "@/components/auth/register-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CustomClassSubjectPicker } from "@/components/subscription/custom-class-subject-picker";
import { useT } from "@/i18n/client";
import { signInInline } from "@/lib/auth-actions";
import {
  calculateBundlePriceBdt,
  calculateCustomPriceBdt,
  CLASS_GROUP_KEYS,
  CLASS_GROUP_LABEL,
  PLAN_TIER_KEYS,
  PLAN_TIER_LABEL,
  type ClassGroupKey,
  type PlanPricingConfig,
  type PlanTierKey,
  type SubscriptionEntitlements,
} from "@/lib/plan-pricing";
import {
  submitCreditsPurchaseRequest,
  submitPlanPurchaseRequest,
} from "@/lib/purchase-actions";

export interface CalculatorClassItem {
  id: string;
  name: string;
  level: number;
  subjects: { id: string; name: string }[];
}

export function PlanCalculator({
  pricingConfig,
  classes,
  piprapayEnabled = false,
  isAuthenticated = true,
  activePlanNotice,
}: {
  pricingConfig: PlanPricingConfig;
  classes: CalculatorClassItem[];
  piprapayEnabled?: boolean;
  isAuthenticated?: boolean;
  activePlanNotice?: string;
}) {
  const t = useT();
  const router = useRouter();
  const [authed, setAuthed] = React.useState(isAuthenticated);
  const [authDialogOpen, setAuthDialogOpen] = React.useState(false);
  const [authTab, setAuthTab] = React.useState<"login" | "register">("register");
  const [loginEmail, setLoginEmail] = React.useState("");
  const [loginPassword, setLoginPassword] = React.useState("");
  const [loginError, setLoginError] = React.useState<string | null>(null);
  const [loginPending, startLoginTransition] = React.useTransition();
  const [pendingAction, setPendingAction] = React.useState<
    (() => void) | null
  >(null);
  const [mode, setMode] = React.useState<"BUNDLE" | "CUSTOM">("BUNDLE");
  const [tier, setTier] = React.useState<PlanTierKey>("STANDARD");
  const [groups, setGroups] = React.useState<ClassGroupKey[]>([
    "PLAY_5",
    "SIX_10",
  ]);
  const [selectedClassIds, setSelectedClassIds] = React.useState<string[]>([]);
  const [selectedSubjects, setSelectedSubjects] = React.useState<
    { classId: string; subjectId: string }[]
  >([]);
  const [resultCard, setResultCard] = React.useState(false);
  const [attendance, setAttendance] = React.useState(false);

  const [txId, setTxId] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [planPending, startPlanTransition] = React.useTransition();

  const [creditQty, setCreditQty] = React.useState("5");
  const [creditTxId, setCreditTxId] = React.useState("");
  const [creditPending, startCreditTransition] = React.useTransition();

  const selectedClassRows = React.useMemo(
    () => classes.filter((c) => selectedClassIds.includes(c.id)),
    [classes, selectedClassIds],
  );

  const estimatedTotal = React.useMemo(() => {
    if (mode === "BUNDLE") {
      return calculateBundlePriceBdt(
        pricingConfig,
        tier,
        groups,
        resultCard,
        attendance,
      );
    }
    return calculateCustomPriceBdt(
      pricingConfig,
      selectedClassRows,
      selectedSubjects.length,
      resultCard,
      attendance,
    );
  }, [
    mode,
    pricingConfig,
    tier,
    groups,
    resultCard,
    attendance,
    selectedClassRows,
    selectedSubjects.length,
  ]);

  function toggleGroup(g: ClassGroupKey) {
    setGroups((prev) =>
      prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g],
    );
  }

  function toggleClass(id: string) {
    setSelectedClassIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
    setSelectedSubjects((prev) => prev.filter((s) => s.classId !== id));
  }

  function toggleSubject(classId: string, subjectId: string) {
    setSelectedSubjects((prev) => {
      const exists = prev.some(
        (s) => s.classId === classId && s.subjectId === subjectId,
      );
      return exists
        ? prev.filter(
            (s) => !(s.classId === classId && s.subjectId === subjectId),
          )
        : [...prev, { classId, subjectId }];
    });
  }

  function executePlanPurchase(method: "MANUAL" | "PIPRAPAY") {
    const entitlements: SubscriptionEntitlements =
      mode === "BUNDLE"
        ? {
            mode: "BUNDLE",
            tier,
            classGroups: groups,
            resultCardEnabled: resultCard,
            attendanceEnabled: attendance,
          }
        : {
            mode: "CUSTOM",
            allowedClassIds: selectedClassIds,
            allowedSubjects: selectedSubjects,
            resultCardEnabled: resultCard,
            attendanceEnabled: attendance,
          };

    startPlanTransition(async () => {
      const res = await submitPlanPurchaseRequest({
        entitlements,
        method,
        transactionId: txId,
        notes,
      });
      if ("error" in res) {
        toast.error(res.error);
        return;
      }
      if (res.redirectUrl) {
        window.location.href = res.redirectUrl;
        return;
      }
      setTxId("");
      setNotes("");
      toast.success(
        t("Purchase request submitted! Our team will verify and activate it shortly."),
      );
    });
  }

  function handlePurchasePlan(method: "MANUAL" | "PIPRAPAY") {
    if (!authed) {
      setPendingAction(() => () => executePlanPurchase(method));
      setAuthDialogOpen(true);
      return;
    }
    executePlanPurchase(method);
  }

  function executeBuyCredits(method: "MANUAL" | "PIPRAPAY") {
    const count = Math.max(1, Number.parseInt(creditQty, 10) || 1);
    startCreditTransition(async () => {
      const res = await submitCreditsPurchaseRequest({
        credits: count,
        method,
        transactionId: creditTxId,
      });
      if ("error" in res) {
        toast.error(res.error);
        return;
      }
      if (res.redirectUrl) {
        window.location.href = res.redirectUrl;
        return;
      }
      setCreditTxId("");
      toast.success(
        t("Credit purchase request submitted! Credits will be added once verified."),
      );
    });
  }

  function handleBuyCredits(method: "MANUAL" | "PIPRAPAY") {
    if (!authed) {
      setPendingAction(() => () => executeBuyCredits(method));
      setAuthDialogOpen(true);
      return;
    }
    executeBuyCredits(method);
  }

  function handleInlineAuthSuccess() {
    setAuthed(true);
    setAuthDialogOpen(false);
    router.refresh();
    const fn = pendingAction;
    setPendingAction(null);
    if (fn) fn();
  }

  function handleInlineLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    startLoginTransition(async () => {
      const res = await signInInline({
        email: loginEmail,
        password: loginPassword,
      });
      if ("error" in res) {
        setLoginError(res.error);
        return;
      }
      handleInlineAuthSuccess();
    });
  }

  const creditCount = Math.max(1, Number.parseInt(creditQty, 10) || 1);
  const creditTotal = creditCount * pricingConfig.perSetQuestionPriceBdt;

  return (
    <Card className="space-y-5 border-border/80 bg-white p-6 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Calculator className="size-5 text-brand" />
          <div>
            <h2 className="text-lg font-medium">{t("Plan Estimator")}</h2>
            <p className="text-xs text-muted-foreground">
              {t(
                "Calculate yearly bundle or per-class/subject pricing, or pay ৳{perSet} per paper set without a yearly plan.",
                { perSet: pricingConfig.perSetQuestionPriceBdt },
              )}
            </p>
          </div>
        </div>
        <div className="rounded-xl bg-brand-50 px-4 py-2 text-right">
          <div className="text-[11px] font-medium uppercase text-brand-900">
            {t("Estimated yearly total")}
          </div>
          <div className="text-xl font-bold tabular-nums text-brand-900">
            ৳{estimatedTotal.toLocaleString("en-US")}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setMode("BUNDLE")}
          className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
            mode === "BUNDLE"
              ? "border-primary bg-primary/10 text-primary"
              : "border-border/70 text-muted-foreground hover:bg-muted/50"
          }`}
        >
          {t("Bundle (Basic / Standard / Premium)")}
        </button>
        <button
          type="button"
          onClick={() => setMode("CUSTOM")}
          className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
            mode === "CUSTOM"
              ? "border-primary bg-primary/10 text-primary"
              : "border-border/70 text-muted-foreground hover:bg-muted/50"
          }`}
        >
          {t("Custom (Per Class / Per Subject)")}
        </button>
      </div>

      {mode === "BUNDLE" ? (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {PLAN_TIER_KEYS.map((tk) => (
              <button
                key={tk}
                type="button"
                onClick={() => setTier(tk)}
                className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                  tier === tk
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border/70 text-muted-foreground hover:bg-muted/50"
                }`}
              >
                {PLAN_TIER_LABEL[tk]}
              </button>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {CLASS_GROUP_KEYS.map((g) => {
              const checked = groups.includes(g);
              const lim = pricingConfig.tiers[tier].limits[g];
              return (
                <label
                  key={g}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm ${
                    checked ? "border-primary bg-primary/5" : "border-border/70"
                  }`}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => toggleGroup(g)}
                  />
                  <div>
                    <div className="font-medium">
                      {CLASS_GROUP_LABEL[g]} · ৳
                      {pricingConfig.tiers[tier].prices[g].toLocaleString("en-US")}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {lim.papers === null ? t("Unlimited") : lim.papers}{" "}
                      {t("papers/yr")} ·{" "}
                      {lim.scans === null ? t("Unlimited") : lim.scans}{" "}
                      {t("scans/yr")}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Includes ৳{fee} annual service fee when any class group is selected.", {
              fee: pricingConfig.serviceFeeBdt,
            })}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <Label className="text-xs text-muted-foreground">
            {t(
              "No service fee · Unlimited papers & scans · ৳{p5}/yr Play–5 class, ৳{p6}/yr 6–12 class, ৳{sub}/yr per subject.",
              {
                p5: pricingConfig.perClassPlay5PriceBdt,
                p6: pricingConfig.perClass6To12PriceBdt,
                sub: pricingConfig.perSubjectPriceBdt,
              },
            )}
          </Label>
          <CustomClassSubjectPicker
            classes={classes}
            pricingConfig={pricingConfig}
            selectedClassIds={selectedClassIds}
            selectedSubjects={selectedSubjects}
            onToggleClass={toggleClass}
            onToggleSubject={toggleSubject}
          />
        </div>
      )}

      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border/70 p-3 text-sm">
          <Checkbox
            checked={resultCard}
            onCheckedChange={(v) => setResultCard(Boolean(v))}
          />
          <div>
            <span className="font-medium">{t("Include Result Card Module")}</span>{" "}
            <span className="text-muted-foreground">
              (+৳{pricingConfig.resultCardPriceBdt.toLocaleString("en-US")}/yr)
            </span>
          </div>
        </label>

        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border/70 p-3 text-sm">
          <Checkbox
            checked={attendance}
            onCheckedChange={(v) => setAttendance(Boolean(v))}
          />
          <div>
            <span className="font-medium">{t("Include Attendance Module")}</span>{" "}
            <span className="text-muted-foreground">
              (+৳{pricingConfig.attendancePriceBdt.toLocaleString("en-US")}/yr)
            </span>
          </div>
        </label>
      </div>

      {/* Plan Purchase Action */}
      <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-4">
        <div className="text-sm font-medium">{t("Purchase selected plan")}</div>
        {activePlanNotice ? (
          <p className="rounded-lg border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
            {activePlanNotice}
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">{t("bKash / Nagad / Bank Transaction ID")}</Label>
            <Input
              value={txId}
              onChange={(e) => setTxId(e.target.value)}
              placeholder={t("e.g. TXN12345678")}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("Notes (optional)")}</Label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("Sender number or note")}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="brand"
            size="sm"
            disabled={planPending || estimatedTotal <= 0}
            onClick={() => handlePurchasePlan("MANUAL")}
          >
            {planPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
            {t("Submit purchase request")} (৳{estimatedTotal.toLocaleString("en-US")})
          </Button>
          {piprapayEnabled ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={planPending || estimatedTotal <= 0}
              onClick={() => handlePurchasePlan("PIPRAPAY")}
            >
              <CreditCard className="size-4" />
              {t("Pay online (PipraPay)")}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Pay-Per-Paper Credits */}
      <div className="space-y-3 rounded-xl border border-border/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Ticket className="size-4 text-brand" />
            <div>
              <div className="text-sm font-medium">
                {t("Buy Pay-Per-Paper Credits")} (৳{pricingConfig.perSetQuestionPriceBdt} / {t("set")})
              </div>
              <p className="text-xs text-muted-foreground">
                {t("Create individual question papers anytime without a yearly subscription.")}
              </p>
            </div>
          </div>
          <div className="text-sm font-semibold tabular-nums">
            ৳{creditTotal.toLocaleString("en-US")}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">{t("Number of paper sets")}</Label>
            <Input
              type="number"
              min={1}
              max={1000}
              value={creditQty}
              onChange={(e) => setCreditQty(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("bKash / Nagad / Bank Transaction ID")}</Label>
            <Input
              value={creditTxId}
              onChange={(e) => setCreditTxId(e.target.value)}
              placeholder={t("e.g. TXN12345678")}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={creditPending}
            onClick={() => handleBuyCredits("MANUAL")}
          >
            {creditPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
            {t("Request {count} credits", { count: creditCount })} (৳
            {creditTotal.toLocaleString("en-US")})
          </Button>
          {piprapayEnabled ? (
            <Button
              type="button"
              variant="brand"
              size="sm"
              disabled={creditPending}
              onClick={() => handleBuyCredits("PIPRAPAY")}
            >
              <CreditCard className="size-4" />
              {t("Pay online (PipraPay)")}
            </Button>
          ) : null}
        </div>
      </div>

      <Dialog open={authDialogOpen} onOpenChange={setAuthDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Sign in or register to continue")}</DialogTitle>
            <DialogDescription>
              {t(
                "Create an institution account or sign in so we can attach this purchase to your institution.",
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 rounded-xl border border-border/70 bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setAuthTab("register")}
              className={`rounded-lg py-2 text-sm font-medium transition-colors ${
                authTab === "register"
                  ? "bg-white text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("Register")}
            </button>
            <button
              type="button"
              onClick={() => setAuthTab("login")}
              className={`rounded-lg py-2 text-sm font-medium transition-colors ${
                authTab === "login"
                  ? "bg-white text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("Sign in")}
            </button>
          </div>

          {authTab === "register" ? (
            <RegisterForm
              onSuccess={handleInlineAuthSuccess}
              submitLabel={t("Register & continue checkout")}
            />
          ) : (
            <form onSubmit={handleInlineLogin} className="space-y-4">
              {loginError ? (
                <p className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {loginError}
                </p>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="checkout-email">{t("Email")}</Label>
                <Input
                  id="checkout-email"
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="checkout-password">{t("Password")}</Label>
                <Input
                  id="checkout-password"
                  type="password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                />
              </div>
              <Button
                type="submit"
                variant="brand"
                className="w-full"
                disabled={loginPending}
              >
                {loginPending ? <Loader2 className="size-4 animate-spin" /> : null}
                {t("Sign in & continue checkout")}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
