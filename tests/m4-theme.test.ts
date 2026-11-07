import { describe, expect, it } from "vitest";
import {
  INK,
  WHITE,
  brandForeground,
  contrastGrade,
  contrastRatio,
  normalizeHex,
  relativeLuminance,
} from "@/lib/color";
import {
  daysUntil,
  effectiveStatus,
  limitReached,
  subscriptionNotice,
  usagePercent,
  type SubscriptionSummary,
} from "@/lib/subscription-status";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-11-02T12:00:00.000Z");

function summary(
  overrides: Partial<SubscriptionSummary> = {},
): SubscriptionSummary {
  return {
    id: "sub_1",
    status: "ACTIVE",
    planName: "Yearly",
    planCode: "YEARLY",
    priceBdt: 12000,
    durationDays: 365,
    currentPeriodEnd: new Date(NOW.getTime() + 90 * DAY),
    trialEndsAt: null,
    cancelAtPeriodEnd: false,
    maxQuestions: 5000,
    maxPapers: 50,
    maxStaff: 20,
    questionCount: 100,
    paperCount: 12,
    staffCount: 5,
    ...overrides,
  };
}

describe("normalizeHex", () => {
  it("lower-cases a valid six-digit hex", () => {
    expect(normalizeHex("  #276500 ")).toBe("#276500");
    expect(normalizeHex("#ABCDEF")).toBe("#abcdef");
  });

  it("rejects anything that is not six-digit hex", () => {
    for (const value of ["", "276500", "#27650", "#2765000", "#gggggg", "red"]) {
      expect(normalizeHex(value)).toBeNull();
    }
  });
});

describe("relativeLuminance", () => {
  it("puts white at 1 and black at 0", () => {
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 5);
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
  });
});

describe("contrastRatio", () => {
  it("returns 21 for black on white", () => {
    expect(contrastRatio("#000000", WHITE)).toBeCloseTo(21, 1);
  });

  it("is symmetric", () => {
    expect(contrastRatio("#276500", WHITE)).toBeCloseTo(
      contrastRatio(WHITE, "#276500"),
      10,
    );
  });

  it("never drops below 1", () => {
    expect(contrastRatio("#276500", "#276500")).toBeCloseTo(1, 10);
  });
});

describe("brandForeground", () => {
  it("uses white text on dark brands", () => {
    expect(brandForeground("#276500")).toBe(WHITE);
    expect(brandForeground("#1d4ed8")).toBe(WHITE);
    expect(brandForeground("#000000")).toBe(WHITE);
  });

  it("uses ink text on light brands", () => {
    expect(brandForeground("#ffffff")).toBe(INK);
    expect(brandForeground("#fde68a")).toBe(INK);
  });

  it("always picks the higher-contrast option", () => {
    for (const brand of ["#276500", "#7e22ce", "#f59e0b", "#e5e7eb"]) {
      expect(contrastRatio(brand, brandForeground(brand))).toBeGreaterThanOrEqual(
        Math.min(
          contrastRatio(brand, WHITE),
          contrastRatio(brand, INK),
        ),
      );
    }
  });
});

describe("contrastGrade", () => {
  it("grades normal text at WCAG thresholds", () => {
    expect(contrastGrade(7)).toBe("AAA");
    expect(contrastGrade(4.5)).toBe("AA");
    expect(contrastGrade(3)).toBe("AA large");
    expect(contrastGrade(2.9)).toBe("Fail");
  });

  it("allows a lower ratio for large text", () => {
    expect(contrastGrade(3, true)).toBe("AA");
    expect(contrastGrade(2.9, true)).toBe("Fail");
  });
});

describe("daysUntil", () => {
  it("rounds partial days up", () => {
    expect(daysUntil(new Date(NOW.getTime() + 1.5 * DAY), NOW)).toBe(2);
  });

  it("is zero or negative once the date has passed", () => {
    expect(daysUntil(new Date(NOW.getTime() - DAY), NOW)).toBe(-1);
  });
});

describe("effectiveStatus", () => {
  it("keeps the stored status while the period is live", () => {
    expect(effectiveStatus(summary(), NOW)).toBe("ACTIVE");
  });

  it("expires once the period ends", () => {
    expect(
      effectiveStatus(summary({ currentPeriodEnd: NOW }), NOW),
    ).toBe("EXPIRED");
  });

  it("expires a trial whose trial date has passed", () => {
    expect(
      effectiveStatus(
        summary({ status: "TRIAL", trialEndsAt: new Date(NOW.getTime() - DAY) }),
        NOW,
      ),
    ).toBe("EXPIRED");
  });

  it("respects cancelled and past-due as-is", () => {
    expect(effectiveStatus(summary({ status: "CANCELLED" }), NOW)).toBe(
      "CANCELLED",
    );
    expect(effectiveStatus(summary({ status: "PAST_DUE" }), NOW)).toBe(
      "PAST_DUE",
    );
  });
});

describe("subscriptionNotice", () => {
  it("warns about a missing plan", () => {
    const notice = subscriptionNotice(null);
    expect(notice?.tone).toBe("danger");
    expect(notice?.title).toBe("No active plan");
  });

  it("says nothing while the plan is comfortably live", () => {
    expect(subscriptionNotice(summary(), NOW)).toBeNull();
  });

  it("warns inside the last week", () => {
    const notice = subscriptionNotice(
      summary({ currentPeriodEnd: new Date(NOW.getTime() + 3 * DAY) }),
      NOW,
    );
    expect(notice?.tone).toBe("warning");
    expect(notice?.title).toBe("Plan ends in 3 days");
  });

  it("warns during the grace window after the period ends", () => {
    const notice = subscriptionNotice(
      summary({ currentPeriodEnd: new Date(NOW.getTime() - DAY) }),
      NOW,
    );
    expect(notice?.tone).toBe("warning");
    expect(notice?.title).toContain("Grace period");
  });

  it("reports a plan past its grace window as danger", () => {
    const notice = subscriptionNotice(
      summary({ currentPeriodEnd: new Date(NOW.getTime() - 8 * DAY) }),
      NOW,
    );
    expect(notice?.tone).toBe("danger");
    expect(notice?.title).toBe("Read-only mode");
  });

  it("warns during the last days of a trial", () => {
    const notice = subscriptionNotice(
      summary({
        status: "TRIAL",
        trialEndsAt: new Date(NOW.getTime() + 2 * DAY),
      }),
      NOW,
    );
    expect(notice?.tone).toBe("warning");
    expect(notice?.title).toBe("Trial ends in 2 days");
  });
});

describe("limit helpers", () => {
  it("treats a null limit as unlimited", () => {
    expect(limitReached(10_000, null)).toBe(false);
    expect(limitReached(10_000, 0)).toBe(false);
    expect(usagePercent(10_000, null)).toBe(0);
  });

  it("flags a reached limit and caps the bar at 100%", () => {
    expect(limitReached(500, 500)).toBe(true);
    expect(limitReached(499, 500)).toBe(false);
    expect(usagePercent(500, 500)).toBe(100);
    expect(usagePercent(9_000, 500)).toBe(100);
    expect(usagePercent(50, 200)).toBe(25);
  });
});
