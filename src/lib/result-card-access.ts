import { cache } from "react";
import { db } from "@/lib/db";
import { parseEntitlements } from "@/lib/plan-pricing";

const loadCurrentEntitlements = cache(async (institutionId: string) => {
  const sub = await db.subscription.findFirst({
    where: { institutionId, status: { not: "EXPIRED" } },
    orderBy: [{ createdAt: "desc" }],
    select: { entitlements: true },
  });
  if (!sub) return { hasSub: false as const, ent: null };
  return { hasSub: true as const, ent: parseEntitlements(sub.entitlements) };
});

export const hasResultCardAccess = cache(
  async (institutionId: string): Promise<boolean> => {
    const { hasSub, ent } = await loadCurrentEntitlements(institutionId);
    if (!hasSub) return false;
    // Legacy plans without modular entitlements keep full access.
    if (!ent) return true;
    return ent.resultCardEnabled;
  },
);

export const hasAnswerSheetAccess = cache(
  async (institutionId: string): Promise<boolean> => {
    const { hasSub, ent } = await loadCurrentEntitlements(institutionId);
    if (!hasSub) return false;
    if (!ent) return true;
    return ent.answerSheetEnabled !== false;
  },
);

export const hasAutoGenerateAccess = cache(
  async (institutionId: string): Promise<boolean> => {
    const { hasSub, ent } = await loadCurrentEntitlements(institutionId);
    if (!hasSub) return false;
    if (!ent) return true;
    return ent.autoGenerateEnabled !== false;
  },
);

export const hasAiScanAccess = cache(
  async (institutionId: string): Promise<boolean> => {
    const { hasSub, ent } = await loadCurrentEntitlements(institutionId);
    if (!hasSub) return false;
    if (!ent) return true;
    return ent.aiScanEnabled !== false;
  },
);

export const hasAttendanceAccess = cache(
  async (institutionId: string): Promise<boolean> => {
    const { hasSub, ent } = await loadCurrentEntitlements(institutionId);
    if (!hasSub) return false;
    // Legacy plans without modular entitlements keep full access.
    if (!ent) return true;
    return Boolean(ent.attendanceEnabled);
  },
);

/** Students directory is needed by both Result Card and Attendance modules. */
export const hasStudentDirectoryAccess = cache(
  async (institutionId: string): Promise<boolean> => {
    const [rc, att] = await Promise.all([
      hasResultCardAccess(institutionId),
      hasAttendanceAccess(institutionId),
    ]);
    return rc || att;
  },
);
