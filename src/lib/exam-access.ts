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

/**
 * The class+subject pairs a viewer may work with, or null when they are not
 * limited to specific ones. Institution admins and platform staff see
 * everything; a teacher is limited to their teaching assignments.
 */
export function teachingLimit(
  viewer: ExamViewer,
  roleKey: string | null,
): TeachingPair[] | null {
  if (viewer.isPlatformAdmin || roleKey === "school_admin") return null;
  const pairs = assignedPairs(viewer);
  if (pairs.length) return pairs;
  return roleKey === "teacher" ? [] : null;
}

export function pairKey(pair: TeachingPair) {
  return `${pair.classId}:${pair.subjectId}`;
}

export function withinTeachingLimit(
  limit: TeachingPair[] | null,
  pair: TeachingPair,
) {
  return (
    limit === null ||
    limit.some(
      (item) => item.classId === pair.classId && item.subjectId === pair.subjectId,
    )
  );
}

/** Narrows the class/subject picker to the pairs a viewer may choose. */
export function limitTaxonomy<C extends { id: string }, S extends { id: string }>(
  limit: TeachingPair[] | null,
  classes: C[],
  subjects: S[],
  pairs: TeachingPair[],
) {
  if (!limit) return { classes, subjects, pairs };
  const allowed = new Set(limit.map(pairKey));
  const kept = pairs.filter((pair) => allowed.has(pairKey(pair)));
  const classIds = new Set(kept.map((pair) => pair.classId));
  const subjectIds = new Set(kept.map((pair) => pair.subjectId));
  return {
    classes: classes.filter((item) => classIds.has(item.id)),
    subjects: subjects.filter((item) => subjectIds.has(item.id)),
    pairs: kept,
  };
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
