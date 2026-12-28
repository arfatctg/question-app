"use client";

import * as React from "react";
import { Layers, Loader2, Ticket } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CustomClassSubjectPicker } from "@/components/subscription/custom-class-subject-picker";
import { useT } from "@/i18n/client";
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
  assignModularSubscription,
  grantPaperCredits,
} from "@/lib/master-actions";

export interface ClassWithSubjects {
  id: string;
  name: string;
  level: number;
  subjects: { id: string; name: string }[];
}

export function ModularSubscriptionDialog({
  institutionId,
  institutionName,
  pricingConfig,
  classes,
  initialEntitlements,
}: {
  institutionId: string;
  institutionName: string;
  pricingConfig: PlanPricingConfig;
  classes: ClassWithSubjects[];
  initialEntitlements: SubscriptionEntitlements | null;
}) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  const [mode, setMode] = React.useState<"BUNDLE" | "CUSTOM">(
    initialEntitlements?.mode ?? "BUNDLE",
  );
  const [tier, setTier] = React.useState<PlanTierKey>(
    initialEntitlements?.tier ?? "STANDARD",
  );
  const [classGroups, setClassGroups] = React.useState<ClassGroupKey[]>(
    initialEntitlements?.classGroups ?? ["PLAY_5", "SIX_10"],
  );
  const [allowedClassIds, setAllowedClassIds] = React.useState<string[]>(
    initialEntitlements?.allowedClassIds ?? [],
  );
  const [allowedSubjects, setAllowedSubjects] = React.useState<
    { classId: string; subjectId: string }[]
  >(initialEntitlements?.allowedSubjects ?? []);
  const [resultCardEnabled, setResultCardEnabled] = React.useState<boolean>(
    initialEntitlements?.resultCardEnabled ?? false,
  );
  const [attendanceEnabled, setAttendanceEnabled] = React.useState<boolean>(
    initialEntitlements?.attendanceEnabled ?? false,
  );
  const [status, setStatus] = React.useState<"TRIAL" | "ACTIVE" | "PAST_DUE">(
    "ACTIVE",
  );
  const [days, setDays] = React.useState("365");
  const [priceOverride, setPriceOverride] = React.useState<string>("");
  const [notes, setNotes] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  const selectedClassRows = React.useMemo(
    () => classes.filter((c) => allowedClassIds.includes(c.id)),
    [classes, allowedClassIds],
  );

  const computedPrice = React.useMemo(() => {
    if (mode === "BUNDLE") {
      return calculateBundlePriceBdt(
        pricingConfig,
        tier,
        classGroups,
        resultCardEnabled,
        attendanceEnabled,
      );
    }
    return calculateCustomPriceBdt(
      pricingConfig,
      selectedClassRows,
      allowedSubjects.length,
      resultCardEnabled,
      attendanceEnabled,
    );
  }, [
    mode,
    pricingConfig,
    tier,
    classGroups,
    resultCardEnabled,
    attendanceEnabled,
    selectedClassRows,
    allowedSubjects.length,
  ]);

  function toggleGroup(group: ClassGroupKey) {
    setClassGroups((prev) =>
      prev.includes(group) ? prev.filter((g) => g !== group) : [...prev, group],
    );
  }

  function toggleClass(classId: string) {
    setAllowedClassIds((prev) => {
      const next = prev.includes(classId)
        ? prev.filter((id) => id !== classId)
        : [...prev, classId];
      return next;
    });
    // If whole class is selected, clear redundant individual subjects for that class
    setAllowedSubjects((prev) => prev.filter((s) => s.classId !== classId));
  }

  function toggleSubject(classId: string, subjectId: string) {
    setAllowedSubjects((prev) => {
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

  function handleSave() {
    if (
      mode === "BUNDLE" &&
      classGroups.length === 0 &&
      !resultCardEnabled &&
      !attendanceEnabled
    ) {
      toast.error(t("Select at least one class group or add-on module."));
      return;
    }
    if (
      mode === "CUSTOM" &&
      allowedClassIds.length === 0 &&
      allowedSubjects.length === 0 &&
      !resultCardEnabled &&
      !attendanceEnabled
    ) {
      toast.error(t("Select at least one class, subject, or add-on module."));
      return;
    }

    const finalPrice =
      priceOverride.trim() !== ""
        ? Math.max(0, Number.parseInt(priceOverride, 10) || 0)
        : computedPrice;

    const entitlements: SubscriptionEntitlements =
      mode === "BUNDLE"
        ? {
            mode: "BUNDLE",
            tier,
            classGroups,
            resultCardEnabled,
            attendanceEnabled,
          }
        : {
            mode: "CUSTOM",
            allowedClassIds,
            allowedSubjects,
            resultCardEnabled,
            attendanceEnabled,
          };

    startTransition(async () => {
      const res = await assignModularSubscription({
        institutionId,
        entitlements,
        priceBdt: finalPrice,
        days: Number.parseInt(days, 10) || 365,
        status,
        notes,
      });
      if ("error" in res) {
        toast.error(res.error);
        return;
      }
      toast.success(t("Modular subscription assigned."));
      setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="brand" size="sm">
          <Layers className="size-4" />
          {t("Assign modular plan")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {t("Assign modular plan — {name}", { name: institutionName })}
          </DialogTitle>
          <DialogDescription>
            {t(
              "Choose a class-group bundle or pick individual classes & subjects (no service fee, unlimited papers & scans).",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Mode Switch */}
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
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label>{t("Tier")}</Label>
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
              </div>

              <div className="space-y-1.5">
                <Label>{t("Class groups")}</Label>
                <div className="grid gap-2 sm:grid-cols-3">
                  {CLASS_GROUP_KEYS.map((g) => {
                    const checked = classGroups.includes(g);
                    const lim = pricingConfig.tiers[tier].limits[g];
                    return (
                      <label
                        key={g}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm ${
                          checked
                            ? "border-primary bg-primary/5"
                            : "border-border/70"
                        }`}
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleGroup(g)}
                        />
                        <div className="min-w-0">
                          <div className="font-medium">
                            {CLASS_GROUP_LABEL[g]} · ৳
                            {pricingConfig.tiers[tier].prices[g].toLocaleString("en-US")}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {lim.papers === null ? t("Unlimited") : lim.papers}{" "}
                            {t("papers")} ·{" "}
                            {lim.scans === null ? t("Unlimited") : lim.scans}{" "}
                            {t("scans")}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Label>
                {t(
                  "Select classes (৳{p5}/yr Play–5, ৳{p6}/yr 6–12) or individual subjects (৳{sub}/yr)",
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
                selectedClassIds={allowedClassIds}
                selectedSubjects={allowedSubjects}
                onToggleClass={toggleClass}
                onToggleSubject={toggleSubject}
              />
            </div>
          )}

          {/* Add-on Modules */}
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border/70 p-3 text-sm">
              <div className="flex items-center gap-2.5">
                <Checkbox
                  checked={resultCardEnabled}
                  onCheckedChange={(v) => setResultCardEnabled(Boolean(v))}
                />
                <div>
                  <div className="font-medium">
                    {t("Result Card Module")} (+৳
                    {pricingConfig.resultCardPriceBdt.toLocaleString("en-US")})
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t("Unlocks Students, Marks Entry, Admit Cards, Results & Promotion.")}
                  </div>
                </div>
              </div>
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border/70 p-3 text-sm">
              <div className="flex items-center gap-2.5">
                <Checkbox
                  checked={attendanceEnabled}
                  onCheckedChange={(v) => setAttendanceEnabled(Boolean(v))}
                />
                <div>
                  <div className="font-medium">
                    {t("Attendance Module")} (+৳
                    {pricingConfig.attendancePriceBdt.toLocaleString("en-US")})
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t("Unlocks Students directory and daily class attendance roll-call.")}
                  </div>
                </div>
              </div>
            </label>
          </div>

          {/* Status, Days, Price Override */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>{t("Status")}</Label>
              <Select
                value={status}
                onValueChange={(v) =>
                  setStatus(v as "TRIAL" | "ACTIVE" | "PAST_DUE")
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">{t("Paid / active")}</SelectItem>
                  <SelectItem value="TRIAL">{t("Trial")}</SelectItem>
                  <SelectItem value="PAST_DUE">{t("Past due")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{t("Period (days)")}</Label>
              <Input
                type="number"
                min={1}
                max={3650}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>
                {t("Final price (TK)")} · {t("Auto")}: ৳
                {computedPrice.toLocaleString("en-US")}
              </Label>
              <Input
                type="number"
                min={0}
                placeholder={String(computedPrice)}
                value={priceOverride}
                onChange={(e) => setPriceOverride(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label>{t("Notes")}</Label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("Optional context for the audit log")}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={pending}
          >
            {t("Cancel")}
          </Button>
          <Button variant="brand" onClick={handleSave} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t("Assign plan")} (৳
            {(priceOverride.trim() !== ""
              ? Math.max(0, Number.parseInt(priceOverride, 10) || 0)
              : computedPrice
            ).toLocaleString("en-US")}
            )
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function GrantCreditsDialog({
  institutionId,
  perSetPriceBdt,
  currentCredits,
}: {
  institutionId: string;
  perSetPriceBdt: number;
  currentCredits: number;
}) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  const [credits, setCredits] = React.useState("1");
  const [notes, setNotes] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  const count = Math.max(1, Number.parseInt(credits, 10) || 1);

  function handleGrant() {
    startTransition(async () => {
      const res = await grantPaperCredits({
        institutionId,
        credits: count,
        notes,
      });
      if ("error" in res) {
        toast.error(res.error);
        return;
      }
      toast.success(
        t("Granted {count} paper credits (total: {total}).", {
          count,
          total: res.paperCredits,
        }),
      );
      setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Ticket className="size-4" />
          {t("Paper credits")} ({currentCredits})
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Grant pay-per-paper credits")}</DialogTitle>
          <DialogDescription>
            {t("Each credit allows creating 1 question paper set (৳{price} / set).", {
              price: perSetPriceBdt,
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>{t("Credits to add")}</Label>
            <Input
              type="number"
              min={1}
              max={10000}
              value={credits}
              onChange={(e) => setCredits(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t("Estimated total")}: ৳{(count * perSetPriceBdt).toLocaleString("en-US")}
            </p>
          </div>
          <div className="space-y-1">
            <Label>{t("Notes")}</Label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("Payment reference or note")}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            {t("Cancel")}
          </Button>
          <Button variant="brand" onClick={handleGrant} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t("Add credits")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
