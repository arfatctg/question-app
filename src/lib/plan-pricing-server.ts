import { cache } from "react";
import { db } from "@/lib/db";
import {
  DEFAULT_PLAN_PRICING_CONFIG,
  parsePlanPricingConfig,
  type PlanPricingConfig,
} from "@/lib/plan-pricing";

export const PLAN_PRICING_SETTING_KEY = "plan_pricing_config";

export const loadPlanPricingConfig = cache(
  async (): Promise<PlanPricingConfig> => {
    const row = await db.platformSetting.findUnique({
      where: { key: PLAN_PRICING_SETTING_KEY },
      select: { value: true },
    });
    if (!row) return DEFAULT_PLAN_PRICING_CONFIG;
    return parsePlanPricingConfig(row.value);
  },
);

export async function savePlanPricingConfig(
  config: PlanPricingConfig,
): Promise<PlanPricingConfig> {
  const normalized = parsePlanPricingConfig(config);
  await db.platformSetting.upsert({
    where: { key: PLAN_PRICING_SETTING_KEY },
    create: {
      key: PLAN_PRICING_SETTING_KEY,
      value: normalized as unknown as object,
    },
    update: {
      value: normalized as unknown as object,
    },
  });
  return normalized;
}
