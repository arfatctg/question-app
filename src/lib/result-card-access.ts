import { cache } from "react";
import { db } from "@/lib/db";
import { parseEntitlements } from "@/lib/plan-pricing";

export const hasResultCardAccess = cache(
  async (institutionId: string): Promise<boolean> => {
    const sub = await db.subscription.findFirst({
      where: { institutionId, status: { not: "EXPIRED" } },
      orderBy: [{ createdAt: "desc" }],
      select: { entitlements: true },
    });
    if (!sub) return false;
    const ent = parseEntitlements(sub.entitlements);
    // Legacy plans without modular entitlements keep full access.
    if (!ent) return true;
    return ent.resultCardEnabled;
  },
);
