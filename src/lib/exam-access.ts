import type { PermissionScope } from "@prisma/client";
import { PERMISSIONS, permissionScope } from "@/lib/permissions";

export type ExamViewer = {
  userId: string;
  institutionId: string;
  isPlatformAdmin: boolean;
};

export type ExamOwnership = {
  institutionId: string;
  createdById: string | null;
  assigneeId: string | null;
};

export type ExamPermissionKey =
  | typeof PERMISSIONS.examView
  | typeof PERMISSIONS.examCreate
  | typeof PERMISSIONS.examUpdate
  | typeof PERMISSIONS.examDelete;

export function resolveExamScope(
  viewer: ExamViewer,
  permissions: Record<string, PermissionScope> | undefined,
  key: ExamPermissionKey,
): PermissionScope | null {
  if (viewer.isPlatformAdmin) return "ALL";
  return permissionScope(permissions, key);
}

/**
 * Tenant membership is checked first so a tenant filter can never be skipped
 * by a scope that happens to match.
 */
export function canAccessExam(
  viewer: ExamViewer,
  scope: PermissionScope | null,
  exam: ExamOwnership,
) {
  if (!scope) return false;
  if (exam.institutionId !== viewer.institutionId) return false;
  if (scope === "ALL") return true;
  if (scope === "OWN") return exam.createdById === viewer.userId;
  return exam.assigneeId === viewer.userId;
}

/** Where clause for the viewer's exam scope; caller adds institutionId. */
export function examScopeWhere(
  viewer: ExamViewer,
  scope: PermissionScope | null,
) {
  if (!scope || scope === "ALL") return {};
  if (scope === "OWN") return { createdById: viewer.userId };
  return {
    OR: [
      { assigneeId: viewer.userId },
      { createdById: viewer.userId },
    ],
  };
}
