import { describe, expect, it } from "vitest";
import {
  calculateBundlePriceBdt,
  calculateCustomPriceBdt,
  classGroupForLevel,
  DEFAULT_PLAN_PRICING_CONFIG,
  parseEntitlements,
  parsePlanPricingConfig,
} from "@/lib/plan-pricing";

describe("plan-pricing", () => {
  it("maps class levels to class groups", () => {
    expect(classGroupForLevel(0)).toBe("PLAY_5");
    expect(classGroupForLevel(5)).toBe("PLAY_5");
    expect(classGroupForLevel(6)).toBe("SIX_10");
    expect(classGroupForLevel(10)).toBe("SIX_10");
    expect(classGroupForLevel(11)).toBe("ELEVEN_12");
    expect(classGroupForLevel(12)).toBe("ELEVEN_12");
  });

  it("matches the All and Play-10 bundle prices across Basic, Standard, and Premium", () => {
    const cfg = DEFAULT_PLAN_PRICING_CONFIG;

    expect(
      calculateBundlePriceBdt(cfg, "BASIC", ["PLAY_5", "SIX_10", "ELEVEN_12"], true),
    ).toBe(11500);
    expect(
      calculateBundlePriceBdt(cfg, "STANDARD", ["PLAY_5", "SIX_10", "ELEVEN_12"], true),
    ).toBe(14000);
    expect(
      calculateBundlePriceBdt(cfg, "PREMIUM", ["PLAY_5", "SIX_10", "ELEVEN_12"], true),
    ).toBe(18500);

    expect(
      calculateBundlePriceBdt(cfg, "BASIC", ["PLAY_5", "SIX_10"], false),
    ).toBe(6500);
    expect(
      calculateBundlePriceBdt(cfg, "STANDARD", ["PLAY_5", "SIX_10"], false),
    ).toBe(8500);
    expect(
      calculateBundlePriceBdt(cfg, "PREMIUM", ["PLAY_5", "SIX_10"], false),
    ).toBe(12000);
  });

  it("calculates custom per-class and per-subject pricing without service fee", () => {
    const cfg = DEFAULT_PLAN_PRICING_CONFIG;
    // 1 class in Play-5 (500) + 1 class in 6-12 (1300) + 2 subjects (400) = 2200
    expect(
      calculateCustomPriceBdt(cfg, [{ level: 3 }, { level: 9 }], 2, false),
    ).toBe(2200);
    // With Result Card (+3000) = 5200
    expect(
      calculateCustomPriceBdt(cfg, [{ level: 3 }, { level: 9 }], 2, true),
    ).toBe(5200);
  });

  it("parses pricing config overrides and subscription entitlements safely", () => {
    const custom = parsePlanPricingConfig({
      serviceFeeBdt: 1500,
      tiers: {
        BASIC: {
          limits: { PLAY_5: { papers: 250, scans: 120 } },
        },
      },
    });
    expect(custom.serviceFeeBdt).toBe(1500);
    expect(custom.tiers.BASIC.limits.PLAY_5).toEqual({ papers: 250, scans: 120 });
    expect(custom.tiers.PREMIUM.limits.PLAY_5).toEqual({ papers: null, scans: null });

    const ent = parseEntitlements({
      mode: "BUNDLE",
      tier: "STANDARD",
      classGroups: ["PLAY_5", "SIX_10"],
      resultCardEnabled: true,
    });
    expect(ent).toEqual({
      mode: "BUNDLE",
      tier: "STANDARD",
      classGroups: ["PLAY_5", "SIX_10"],
      resultCardEnabled: true,
    });
  });
});
