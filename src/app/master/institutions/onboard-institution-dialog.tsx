"use client";

import * as React from "react";
import { Eye, EyeOff, Plus } from "lucide-react";
import { ClassRangePicker } from "@/components/institution/class-range-picker";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/i18n/client";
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
  const t = useT();
  const [institutionType, setInstitutionType] =
    React.useState<InstitutionTypeValue>("SCHOOL");
  const [enabledClassLevels, setEnabledClassLevels] = React.useState<number[]>(
    () => DEFAULT_CLASS_LEVELS_BY_TYPE.SCHOOL,
  );
  const [customClassesTouched, setCustomClassesTouched] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [planId, setPlanId] = React.useState("none");
  const [resultCardEnabled, setResultCardEnabled] = React.useState(false);

  const selectedGroups = React.useMemo(() => {
    const groups = new Set(enabledClassLevels.map((lvl) => classGroupForLevel(lvl)));
    return Array.from(groups);
  }, [enabledClassLevels]);

  const isTierPlan = planId.startsWith("tier:");

  return (
    <ActionDialog
      trigger={
        <Button>
          {t("New institution")}
          <Plus />
        </Button>
      }
      title={t("Onboard an institution")}
      description={t(
        "A unique institution ID is generated automatically. You can add staff, subscription and branding on the next screen.",
      )}
      action={createInstitution}
      submitLabel={t("Create institution")}
      wide
    >
      <input
        type="hidden"
        name="enabledClassLevels"
        value={JSON.stringify(enabledClassLevels)}
      />
      <FormGrid>
        <Field label={t("Institution name")} htmlFor="institution-name">
          <Input
            id="institution-name"
            name="name"
            placeholder={t("e.g. Motijheel Ideal School")}
            required
          />
        </Field>
        <Field
          label={t("Institution name in Bangla")}
          htmlFor="institution-name-bn"
        >
          <Input
            id="institution-name-bn"
            name="nameBn"
            placeholder="বাংলায় প্রতিষ্ঠানের নাম"
          />
        </Field>

        <Field label={t("Institution type")} htmlFor="institution-type">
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
            <SelectTrigger id="institution-type">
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
        </Field>

        <Field label={t("Contact email")} htmlFor="institution-email">
          <Input
            id="institution-email"
            name="email"
            type="email"
            placeholder="admin@school.edu.bd"
          />
        </Field>

        <Field
          label={t("Password")}
          htmlFor="institution-password"
          hint={t("Optional. Creates an admin login with the contact email.")}
        >
          <div className="relative">
            <Input
              id="institution-password"
              name="password"
              type={showPassword ? "text" : "password"}
              minLength={8}
              autoComplete="new-password"
              placeholder={t("Minimum 8 characters")}
              className="pr-10"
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
        </Field>

        <Field label={t("Phone")} htmlFor="institution-phone">
          <Input
            id="institution-phone"
            name="phone"
            placeholder="+8801XXXXXXXXX"
          />
        </Field>

        <div className="sm:col-span-2">
          <Field label={t("Classes taught")}>
            <ClassRangePicker
              value={enabledClassLevels}
              onChange={(next) => {
                setCustomClassesTouched(true);
                setEnabledClassLevels(next);
              }}
              compact
            />
          </Field>
        </div>

        <Field label={t("Principal / head")} htmlFor="institution-principal">
          <Input
            id="institution-principal"
            name="principalName"
            placeholder={t("Full name")}
          />
        </Field>
        <Field label={t("Brand colour")} htmlFor="institution-brand">
          <Input
            id="institution-brand"
            name="brandColor"
            type="color"
            defaultValue="#276500"
            className="h-11 w-full cursor-pointer rounded-full px-2 py-1"
          />
        </Field>
        <Field
          label={t("Address")}
          htmlFor="institution-address"
          className="sm:col-span-2"
        >
          <Input
            id="institution-address"
            name="address"
            placeholder={t("Street, area, district")}
          />
        </Field>

        <Field label={t("Plan")} htmlFor="institution-plan">
          <Select name="planId" value={planId} onValueChange={setPlanId}>
            <SelectTrigger id="institution-plan">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t("No plan yet")}</SelectItem>
              {PLAN_TIER_KEYS.map((tier: PlanTierKey) => {
                const price = calculateBundlePriceBdt(
                  pricingConfig,
                  tier,
                  selectedGroups,
                  resultCardEnabled,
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
        </Field>

        <Field
          label={t("Trial days")}
          htmlFor="institution-trial"
          hint={t("0 starts the plan immediately.")}
        >
          <Input
            id="institution-trial"
            name="trialDays"
            type="number"
            min={0}
            max={365}
            defaultValue={14}
          />
        </Field>

        {isTierPlan ? (
          <div className="sm:col-span-2">
            <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-border/70 bg-surface/50 px-3.5 py-2.5 text-sm">
              <Checkbox
                name="resultCardEnabled"
                checked={resultCardEnabled}
                onCheckedChange={(checked) =>
                  setResultCardEnabled(checked === true)
                }
              />
              <span className="font-medium">
                {t("Include Result Card add-on")}
              </span>
              <span className="ml-auto text-xs font-semibold text-muted-foreground tabular-nums">
                +৳{pricingConfig.resultCardPriceBdt.toLocaleString("en-BD")}/
                {t("yr")}
              </span>
            </label>
          </div>
        ) : null}
      </FormGrid>
    </ActionDialog>
  );
}
