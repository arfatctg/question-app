"use client";

import * as React from "react";
import {
  AlertCircle,
  Building2,
  CreditCard,
  Eye,
  EyeOff,
  Gift,
  Loader2,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { ClassRangePicker } from "@/components/institution/class-range-picker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { useT } from "@/i18n/client";
import { emptyActionState } from "@/lib/form-state";
import {
  DEFAULT_CLASS_LEVELS_BY_TYPE,
  INSTITUTION_TYPES,
  INSTITUTION_TYPE_LABEL,
  type InstitutionTypeValue,
} from "@/lib/institution-types";
import { createInstitution } from "@/lib/master-actions";
import {
  calculateBundlePriceBdt,
  classGroupForLevel,
  PLAN_TIER_KEYS,
  PLAN_TIER_LABEL,
  type PlanPricingConfig,
  type PlanTierKey,
} from "@/lib/plan-pricing";

export function OnboardInstitutionDialog({
  pricingConfig,
}: {
  pricingConfig: PlanPricingConfig;
}) {
  const [open, setOpen] = React.useState(false);
  const [instance, setInstance] = React.useState(0);
  const t = useT();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setInstance((v) => v + 1);
      }}
    >
      <DialogTrigger asChild>
        <Button>
          {t("New institution")}
          <Plus />
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border/60 bg-gradient-to-r from-brand-50/80 via-background to-background px-6 py-4">
          <div className="flex items-center gap-3 pr-8">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand text-brand-foreground shadow-xs">
              <Building2 className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold tracking-tight">
                {t("Onboard an institution")}
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs">
                {t(
                  "A unique institution ID is generated automatically. You can add staff, subscription and branding on the next screen.",
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {open ? (
          <OnboardForm
            key={instance}
            pricingConfig={pricingConfig}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function OnboardForm({
  pricingConfig,
  onClose,
}: {
  pricingConfig: PlanPricingConfig;
  onClose: () => void;
}) {
  const t = useT();
  const [state, formAction, pending] = React.useActionState(
    createInstitution,
    emptyActionState,
  );
  const scrollBodyRef = React.useRef<HTMLDivElement>(null);

  // Controlled text inputs so React 19 form action completion never wipes user data on error.
  const [name, setName] = React.useState("");
  const [nameBn, setNameBn] = React.useState("");
  const [institutionType, setInstitutionType] =
    React.useState<InstitutionTypeValue>("SCHOOL");
  const [brandColor, setBrandColor] = React.useState("#276500");
  const [enabledClassLevels, setEnabledClassLevels] = React.useState<number[]>(
    () => DEFAULT_CLASS_LEVELS_BY_TYPE.SCHOOL,
  );
  const [customClassesTouched, setCustomClassesTouched] = React.useState(false);

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [phone, setPhone] = React.useState("");
  const [principalName, setPrincipalName] = React.useState("");
  const [address, setAddress] = React.useState("");

  const [planId, setPlanId] = React.useState("none");
  const [trialDays, setTrialDays] = React.useState("14");
  const [trialPaperLimit, setTrialPaperLimit] = React.useState("10");
  const [trialScanLimit, setTrialScanLimit] = React.useState("10");
  const [autoGenerateEnabled, setAutoGenerateEnabled] = React.useState(true);
  const [aiScanEnabled, setAiScanEnabled] = React.useState(true);
  const [answerSheetEnabled, setAnswerSheetEnabled] = React.useState(true);
  const [resultCardEnabled, setResultCardEnabled] = React.useState(false);
  const [attendanceEnabled, setAttendanceEnabled] = React.useState(false);

  React.useEffect(() => {
    if (state.success) {
      toast.success(state.success);
      onClose();
    }
    if (state.error) {
      toast.error(state.error);
      scrollBodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [state, onClose]);

  const selectedGroups = React.useMemo(() => {
    const groups = new Set(
      enabledClassLevels.map((lvl) => classGroupForLevel(lvl)),
    );
    return Array.from(groups);
  }, [enabledClassLevels]);

  const isCustomTrial = planId === "custom-trial";
  const isTierPlan = planId.startsWith("tier:");
  const activeTier = isTierPlan
    ? (planId.slice("tier:".length) as PlanTierKey)
    : null;
  const selectedPrice = activeTier
    ? calculateBundlePriceBdt(
        pricingConfig,
        activeTier,
        selectedGroups,
        resultCardEnabled,
        attendanceEnabled,
      )
    : null;

  return (
    <form
      action={formAction}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <input
        type="hidden"
        name="enabledClassLevels"
        value={JSON.stringify(enabledClassLevels)}
      />
      <input
        type="hidden"
        name="resultCardEnabled"
        value={resultCardEnabled ? "true" : "false"}
      />
      <input
        type="hidden"
        name="attendanceEnabled"
        value={attendanceEnabled ? "true" : "false"}
      />
      {isCustomTrial ? (
        <>
          <input
            type="hidden"
            name="autoGenerateEnabled"
            value={autoGenerateEnabled ? "true" : "false"}
          />
          <input
            type="hidden"
            name="aiScanEnabled"
            value={aiScanEnabled ? "true" : "false"}
          />
          <input
            type="hidden"
            name="answerSheetEnabled"
            value={answerSheetEnabled ? "true" : "false"}
          />
        </>
      ) : null}

      <div
        ref={scrollBodyRef}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5"
      >
        {state.error ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {state.error}
          </p>
        ) : null}

        {/* Section 1: Institution Identity */}
        <div className="space-y-4 rounded-2xl border border-border/70 bg-surface/40 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <Building2 className="size-3.5 text-brand" />
            <span>{t("Institution details")}</span>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="institution-name">{t("Institution name")}</Label>
              <Input
                id="institution-name"
                name="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("e.g. Motijheel Ideal School")}
                required
                className="bg-background"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="institution-name-bn">
                {t("Institution name in Bangla")}
              </Label>
              <Input
                id="institution-name-bn"
                name="nameBn"
                value={nameBn}
                onChange={(e) => setNameBn(e.target.value)}
                placeholder="বাংলায় প্রতিষ্ঠানের নাম"
                className="bg-background"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="institution-type">{t("Institution type")}</Label>
              <Select
                name="type"
                value={institutionType}
                onValueChange={(v) => {
                  const next = v as InstitutionTypeValue;
                  setInstitutionType(next);
                  if (!customClassesTouched) {
                    setEnabledClassLevels(DEFAULT_CLASS_LEVELS_BY_TYPE[next]);
                  }
                }}
              >
                <SelectTrigger id="institution-type" className="bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INSTITUTION_TYPES.map((tVal) => (
                    <SelectItem key={tVal} value={tVal}>
                      {t.text(INSTITUTION_TYPE_LABEL[tVal])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="institution-brand">{t("Brand colour")}</Label>
              <Input
                id="institution-brand"
                name="brandColor"
                type="color"
                value={brandColor}
                onChange={(e) => setBrandColor(e.target.value)}
                className="h-11 w-full cursor-pointer rounded-full bg-background px-2 py-1"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>{t("Classes taught")}</Label>
            <ClassRangePicker
              value={enabledClassLevels}
              onChange={(next) => {
                setCustomClassesTouched(true);
                setEnabledClassLevels(next);
              }}
              compact
            />
          </div>
        </div>

        {/* Section 2: Admin Account & Contact */}
        <div className="space-y-4 rounded-2xl border border-border/70 bg-surface/40 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <ShieldCheck className="size-3.5 text-brand" />
            <span>{t("Admin login & contact")}</span>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="institution-email">{t("Contact email")}</Label>
              <Input
                id="institution-email"
                name="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@school.edu.bd"
                className="bg-background"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="institution-password">{t("Password")}</Label>
              <div className="relative">
                <Input
                  id="institution-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  autoComplete="new-password"
                  placeholder={t("Minimum 8 characters")}
                  className="bg-background pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? t("Hide password") : t("Show password")
                  }
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {t("Optional. Creates an admin login with the contact email.")}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="institution-phone">{t("Phone")}</Label>
              <Input
                id="institution-phone"
                name="phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+8801XXXXXXXXX"
                className="bg-background"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="institution-principal">
                {t("Principal / head")}
              </Label>
              <Input
                id="institution-principal"
                name="principalName"
                value={principalName}
                onChange={(e) => setPrincipalName(e.target.value)}
                placeholder={t("Full name")}
                className="bg-background"
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="institution-address">{t("Address")}</Label>
              <Input
                id="institution-address"
                name="address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={t("Street, area, district")}
                className="bg-background"
              />
            </div>
          </div>
        </div>

        {/* Section 3: Plan & Trial */}
        <div className="space-y-4 rounded-2xl border border-border/70 bg-surface/40 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <CreditCard className="size-3.5 text-brand" />
            <span>{t("Subscription")}</span>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="institution-plan">{t("Plan")}</Label>
              <Select
                name="planId"
                value={planId}
                onValueChange={(val) => {
                  setPlanId(val);
                  if (val === "custom-trial" && (!trialDays || Number(trialDays) < 1)) {
                    setTrialDays("14");
                  }
                }}
              >
                <SelectTrigger id="institution-plan" className="bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("No plan yet")}</SelectItem>
                  <SelectItem value="custom-trial">
                    {t("Custom Free Trial (৳0)")}
                  </SelectItem>
                  {PLAN_TIER_KEYS.map((tier: PlanTierKey) => {
                    const price = calculateBundlePriceBdt(
                      pricingConfig,
                      tier,
                      selectedGroups,
                      resultCardEnabled,
                      attendanceEnabled,
                    );
                    return (
                      <SelectItem key={tier} value={`tier:${tier}`}>
                        {t.text(PLAN_TIER_LABEL[tier])} · ৳
                        {price.toLocaleString("en-BD")}/{t("yr")}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {isCustomTrial || isTierPlan ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="institution-trial">{t("Trial days")}</Label>
                <Input
                  id="institution-trial"
                  name="trialDays"
                  type="number"
                  min={isCustomTrial ? 1 : 0}
                  max={365}
                  value={trialDays}
                  onChange={(e) => setTrialDays(e.target.value)}
                  className="bg-background"
                />
                <p className="text-[11px] text-muted-foreground">
                  {isCustomTrial
                    ? t("Free custom trial duration in days (classes follow Classes taught above).")
                    : t("0 starts the paid yearly plan immediately; >0 starts a trial of this bundle.")}
                </p>
              </div>
            ) : (
              <div className="flex items-center rounded-2xl border border-dashed border-border/80 bg-background/60 px-3.5 py-2.5 text-xs text-muted-foreground">
                {t(
                  "No plan or trial will activate now. You can assign a paid plan or Custom Trial on the institution's Subscription tab later.",
                )}
              </div>
            )}

            {isCustomTrial ? (
              <div className="space-y-3 sm:col-span-2">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="onboard-trial-papers" className="text-xs">
                      {t("Trial paper limit (blank = unlimited)")}
                    </Label>
                    <Input
                      id="onboard-trial-papers"
                      name="trialPaperLimit"
                      type="number"
                      min={0}
                      value={trialPaperLimit}
                      onChange={(e) => setTrialPaperLimit(e.target.value)}
                      placeholder={t("Unlimited")}
                      className="bg-background"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="onboard-trial-scans" className="text-xs">
                      {t("Trial AI scan limit (blank = unlimited)")}
                    </Label>
                    <Input
                      id="onboard-trial-scans"
                      name="trialScanLimit"
                      type="number"
                      min={0}
                      disabled={!aiScanEnabled}
                      value={aiScanEnabled ? trialScanLimit : "0"}
                      onChange={(e) => setTrialScanLimit(e.target.value)}
                      placeholder={t("Unlimited")}
                      className="bg-background"
                    />
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border/70 bg-background px-3 py-2 text-xs font-medium">
                    <Checkbox
                      checked={autoGenerateEnabled}
                      onCheckedChange={(v) => setAutoGenerateEnabled(v === true)}
                    />
                    <span>{t("Auto Generate Paper")}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border/70 bg-background px-3 py-2 text-xs font-medium">
                    <Checkbox
                      checked={aiScanEnabled}
                      onCheckedChange={(v) => setAiScanEnabled(v === true)}
                    />
                    <span>{t("AI Paper Scanner")}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border/70 bg-background px-3 py-2 text-xs font-medium">
                    <Checkbox
                      checked={answerSheetEnabled}
                      onCheckedChange={(v) => setAnswerSheetEnabled(v === true)}
                    />
                    <span>{t("Answer Sheet Generator")}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border/70 bg-background px-3 py-2 text-xs font-medium">
                    <Checkbox
                      checked={resultCardEnabled}
                      onCheckedChange={(v) => setResultCardEnabled(v === true)}
                    />
                    <span>{t("Result Card Module")}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border/70 bg-background px-3 py-2 text-xs font-medium sm:col-span-2">
                    <Checkbox
                      checked={attendanceEnabled}
                      onCheckedChange={(v) => setAttendanceEnabled(v === true)}
                    />
                    <span>{t("Attendance Module")}</span>
                  </label>
                </div>
              </div>
            ) : null}

            {isTierPlan ? (
              <div className="grid gap-2.5 sm:col-span-2 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-border/70 bg-background px-3.5 py-2.5 text-sm">
                  <Checkbox
                    checked={resultCardEnabled}
                    onCheckedChange={(checked) =>
                      setResultCardEnabled(checked === true)
                    }
                  />
                  <span className="font-medium">
                    {t("Include Result Card add-on")}
                  </span>
                  <span className="ml-auto text-xs font-semibold text-muted-foreground tabular-nums">
                    +৳
                    {pricingConfig.resultCardPriceBdt.toLocaleString("en-BD")}/
                    {t("yr")}
                  </span>
                </label>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-border/70 bg-background px-3.5 py-2.5 text-sm">
                  <Checkbox
                    checked={attendanceEnabled}
                    onCheckedChange={(checked) =>
                      setAttendanceEnabled(checked === true)
                    }
                  />
                  <span className="font-medium">
                    {t("Include Attendance add-on")}
                  </span>
                  <span className="ml-auto text-xs font-semibold text-muted-foreground tabular-nums">
                    +৳
                    {pricingConfig.attendancePriceBdt.toLocaleString("en-BD")}/
                    {t("yr")}
                  </span>
                </label>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Sticky Bottom Footer */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-background/95 px-6 py-4 backdrop-blur">
        <div className="text-xs text-muted-foreground">
          {isCustomTrial ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 font-medium text-brand-800">
              <Gift className="size-3.5" />
              <span>
                {t("Custom Free Trial")} · {Math.max(1, Number(trialDays) || 14)}d (৳0)
              </span>
            </span>
          ) : activeTier && selectedPrice !== null ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 font-medium text-brand-800">
              <span>{t.text(PLAN_TIER_LABEL[activeTier])}</span>
              <span>·</span>
              <span className="tabular-nums">
                ৳{selectedPrice.toLocaleString("en-BD")}/{t("yr")}
              </span>
              {Number(trialDays) > 0 ? (
                <span>· {trialDays}d trial</span>
              ) : null}
            </span>
          ) : (
            <span>{t("No plan selected")}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button type="submit" variant="brand" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            {pending ? t("Saving…") : t("Create institution")}
          </Button>
        </div>
      </div>
    </form>
  );
}
