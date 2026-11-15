import type { PermissionScope } from "@prisma/client";
import { PERMISSIONS, permissionScope } from "@/lib/permissions";

export type TeachingPair = { classId: string; subjectId: string };

export type ExamViewer = {
  userId: string;
  institutionId: string;
  isPlatformAdmin: boolean;
  assignments?: TeachingPair[];
};

export type ExamOwnership = {
  institutionId: string;
  createdById: string | null;
  slots?: TeachingPair[];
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

function assignedPairs(viewer: ExamViewer) {
  return viewer.assignments ?? [];
}

function teaches(viewer: ExamViewer, pair: TeachingPair) {
  return assignedPairs(viewer).some(
    (item) => item.classId === pair.classId && item.subjectId === pair.subjectId,
  );
}

/**
 * Tenant membership is checked first so a tenant filter can never be skipped
 * by a scope that happens to match.
 *
 * ASSIGNED means "teaches one of this exam's class+subject pairs"; the creator
 * always keeps access to what they made.
 */
export function canAccessExam(
  viewer: ExamViewer,
  scope: PermissionScope | null,
  exam: ExamOwnership,
) {
  if (!scope) return false;
  if (exam.institutionId !== viewer.institutionId) return false;
  if (scope === "ALL") return true;
  if (exam.createdById === viewer.userId) return true;
  if (scope === "OWN") return false;
  return (exam.slots ?? []).some((slot) => teaches(viewer, slot));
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
      { createdById: viewer.userId },
      ...assignedPairs(viewer).map((pair) => ({
        slots: { some: { classId: pair.classId, subjectId: pair.subjectId } },
      })),
    ],
  };
}
