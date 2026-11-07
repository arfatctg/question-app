import type { PermissionScope } from "@prisma/client";
import { PERMISSIONS, permissionScope } from "@/lib/permissions";
import type { ExamViewer } from "@/lib/exam-access";

export type PaperViewer = ExamViewer;

export type PaperOwnership = {
  institutionId: string;
  createdById: string | null;
  exam: { assigneeId: string | null; createdById: string | null } | null;
};

export type PaperPermissionKey =
  | typeof PERMISSIONS.paperView
  | typeof PERMISSIONS.paperCreate
  | typeof PERMISSIONS.paperUpdate
  | typeof PERMISSIONS.paperDelete
  | typeof PERMISSIONS.paperFinalize
  | typeof PERMISSIONS.paperExport;

export function resolvePaperScope(
  viewer: PaperViewer,
  permissions: Record<string, PermissionScope> | undefined,
  key: PaperPermissionKey,
): PermissionScope | null {
  if (viewer.isPlatformAdmin) return "ALL";
  return permissionScope(permissions, key);
}

export function resolveQuestionScope(
  viewer: PaperViewer,
  permissions: Record<string, PermissionScope> | undefined,
): PermissionScope | null {
  if (viewer.isPlatformAdmin) return "ALL";
  return permissionScope(permissions, PERMISSIONS.questionView);
}

/**
 * Tenant membership is checked first so a scope that happens to match can
 * never reach another institution's paper.
 */
export function canAccessPaper(
  viewer: PaperViewer,
  scope: PermissionScope | null,
  paper: PaperOwnership,
) {
  if (!scope) return false;
  if (paper.institutionId !== viewer.institutionId) return false;
  if (scope === "ALL") return true;
  if (paper.createdById === viewer.userId) return true;
  if (scope === "OWN") return false;
  return paper.exam?.assigneeId === viewer.userId;
}

/** Where clause for the viewer's paper scope; caller adds institutionId. */
export function paperScopeWhere(
  viewer: PaperViewer,
  scope: PermissionScope | null,
) {
  if (!scope) return { id: { in: [] as string[] } };
  if (scope === "ALL") return {};
  if (scope === "OWN") return { createdById: viewer.userId };
  return {
    OR: [
      { createdById: viewer.userId },
      { exam: { assigneeId: viewer.userId } },
    ],
  };
}
