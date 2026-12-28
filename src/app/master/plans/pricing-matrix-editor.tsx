"use client";

import * as React from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/client";
import {
  calculateBundlePriceBdt,
  CLASS_GROUP_KEYS,
  CLASS_GROUP_LABEL,
  PLAN_TIER_KEYS,
  PLAN_TIER_LABEL,
  type ClassGroupKey,
  type PlanPricingConfig,
  type PlanTierKey,
} from "@/lib/plan-pricing";
import { updatePlanPricingConfigAction } from "@/lib/master-actions";

export function PricingMatrixEditor({
  initialConfig,
}: {
  initialConfig: PlanPricingConfig;
}) {
  const t = useT();
  const [config, setConfig] = React.useState<PlanPricingConfig>(initialConfig);
  const [pending, startTransition] = React.useTransition();

  function setScalar(
    field:
      | "serviceFeeBdt"
      | "resultCardPriceBdt"
      | "attendancePriceBdt"
      | "perSetQuestionPriceBdt"
      | "perSubjectPriceBdt"
      | "perClassPlay5PriceBdt"
      | "perClass6To12PriceBdt",
    raw: string,
  ) {
    const val = Math.max(0, Number.parseInt(raw || "0", 10) || 0);
    setConfig((prev) => ({ ...prev, [field]: val }));
  }

  function setTierPrice(tier: PlanTierKey, group: ClassGroupKey, raw: string) {
    const val = Math.max(0, Number.parseInt(raw || "0", 10) || 0);
    setConfig((prev) => ({
      ...prev,
      tiers: {
        ...prev.tiers,
        [tier]: {
          ...prev.tiers[tier],
          prices: { ...prev.tiers[tier].prices, [group]: val },
        },
      },
    }));
  }

  function setTierLimit(
    tier: PlanTierKey,
    group: ClassGroupKey,
    kind: "papers" | "scans",
    raw: string,
  ) {
    const trimmed = raw.trim();
    const val =
      trimmed === "" ? null : Math.max(0, Number.parseInt(trimmed, 10) || 0);
    setConfig((prev) => ({
      ...prev,
      tiers: {
        ...prev.tiers,
        [tier]: {
          ...prev.tiers[tier],
          limits: {
            ...prev.tiers[tier].limits,
            [group]: {
              ...prev.tiers[tier].limits[group],
              [kind]: val,
            },
          },
        },
      },
    }));
  }

  function handleSave() {
    startTransition(async () => {
      const res = await updatePlanPricingConfigAction(config);
      if ("error" in res) {
        toast.error(res.error);
        return;
      }
      setConfig(res.config);
      toast.success(t("Plan pricing & limits updated."));
    });
  }

  return (
    <Card className="space-y-6 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">
            {t("Modular Plan Pricing & Yearly Limits")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "Configure bundle prices, yearly paper & scan limits (leave blank for unlimited), Result Card fee, and pay-per-class/subject/set rates.",
            )}
          </p>
        </div>
        <Button onClick={handleSave} disabled={pending} size="sm">
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {t("Save pricing")}
        </Button>
      </div>

      {/* A-la-carte & Base Fees */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
        <div className="space-y-1">
          <Label className="text-xs">{t("Per Set Question (TK)")}</Label>
          <Input
            type="number"
            min={0}
            value={config.perSetQuestionPriceBdt}
            onChange={(e) => setScalar("perSetQuestionPriceBdt", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("Per Subject Play–12 (TK/yr)")}</Label>
          <Input
            type="number"
            min={0}
            value={config.perSubjectPriceBdt}
            onChange={(e) => setScalar("perSubjectPriceBdt", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("Per Class Play–5 (TK/yr)")}</Label>
          <Input
            type="number"
            min={0}
            value={config.perClassPlay5PriceBdt}
            onChange={(e) => setScalar("perClassPlay5PriceBdt", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("Per Class 6–12 (TK/yr)")}</Label>
          <Input
            type="number"
            min={0}
            value={config.perClass6To12PriceBdt}
            onChange={(e) => setScalar("perClass6To12PriceBdt", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("Result Card (TK/yr)")}</Label>
          <Input
            type="number"
            min={0}
            value={config.resultCardPriceBdt}
            onChange={(e) => setScalar("resultCardPriceBdt", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("Attendance (TK/yr)")}</Label>
          <Input
            type="number"
            min={0}
            value={config.attendancePriceBdt}
            onChange={(e) => setScalar("attendancePriceBdt", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("Service Fee (TK/yr)")}</Label>
          <Input
            type="number"
            min={0}
            value={config.serviceFeeBdt}
            onChange={(e) => setScalar("serviceFeeBdt", e.target.value)}
          />
        </div>
      </div>

      {/* Bundle Pricing Table */}
      <div className="space-y-2">
        <h3 className="text-sm font-medium">{t("Bundle Prices (TK / year)")}</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">{t("Tier")}</th>
                {CLASS_GROUP_KEYS.map((g) => (
                  <th key={g} className="px-2 py-2 font-medium">
                    {CLASS_GROUP_LABEL[g]}
                  </th>
                ))}
                <th className="px-2 py-2 font-medium">{t("Play–10 (auto)")}</th>
                <th className="pl-2 py-2 font-medium">{t("All (auto)")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {PLAN_TIER_KEYS.map((tier) => (
                <tr key={tier}>
                  <td className="py-2 pr-3 font-medium">{PLAN_TIER_LABEL[tier]}</td>
                  {CLASS_GROUP_KEYS.map((g) => (
                    <td key={g} className="px-2 py-2">
                      <Input
                        type="number"
                        min={0}
                        className="h-8 w-24 tabular-nums"
                        value={config.tiers[tier].prices[g]}
                        onChange={(e) => setTierPrice(tier, g, e.target.value)}
                      />
                    </td>
                  ))}
                  <td className="px-2 py-2 font-medium tabular-nums text-muted-foreground">
                    ৳
                    {calculateBundlePriceBdt(
                      config,
                      tier,
                      ["PLAY_5", "SIX_10"],
                      false,
                    ).toLocaleString("en-US")}
                  </td>
                  <td className="pl-2 py-2 font-semibold tabular-nums">
                    ৳
                    {calculateBundlePriceBdt(
                      config,
                      tier,
                      ["PLAY_5", "SIX_10", "ELEVEN_12"],
                      true,
                    ).toLocaleString("en-US")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Yearly Limits Table */}
      <div className="space-y-2">
        <h3 className="text-sm font-medium">
          {t("Yearly Limits (Papers / Scans — blank = Unlimited)")}
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">{t("Tier")}</th>
                {CLASS_GROUP_KEYS.map((g) => (
                  <th key={g} className="px-2 py-2 font-medium">
                    {CLASS_GROUP_LABEL[g]} ({t("Papers / Scans")})
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {PLAN_TIER_KEYS.map((tier) => (
                <tr key={tier}>
                  <td className="py-2 pr-3 font-medium">{PLAN_TIER_LABEL[tier]}</td>
                  {CLASS_GROUP_KEYS.map((g) => {
                    const lim = config.tiers[tier].limits[g];
                    return (
                      <td key={g} className="px-2 py-2">
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="number"
                            min={0}
                            placeholder={t("Unlimited")}
                            className="h-8 w-24 tabular-nums"
                            value={lim.papers ?? ""}
                            onChange={(e) =>
                              setTierLimit(tier, g, "papers", e.target.value)
                            }
                          />
                          <span className="text-muted-foreground">/</span>
                          <Input
                            type="number"
                            min={0}
                            placeholder={t("Unlimited")}
                            className="h-8 w-24 tabular-nums"
                            value={lim.scans ?? ""}
                            onChange={(e) =>
                              setTierLimit(tier, g, "scans", e.target.value)
                            }
                          />
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}
