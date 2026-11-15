import type { PermissionScope } from "@prisma/client";
import { PERMISSIONS, permissionScope } from "@/lib/permissions";
import type { ExamViewer, TeachingPair } from "@/lib/exam-access";

export type PaperViewer = ExamViewer;

export type PaperOwnership = {
  institutionId: string;
  createdById: string | null;
  classId: string;
  subjectId: string;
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

function assignedPairs(viewer: PaperViewer): TeachingPair[] {
  return viewer.assignments ?? [];
}

function teaches(viewer: PaperViewer, paper: PaperOwnership) {
  return assignedPairs(viewer).some(
    (pair) =>
      pair.classId === paper.classId && pair.subjectId === paper.subjectId,
  );
}

/**
 * Tenant membership is checked first so a scope that happens to match can
 * never reach another institution's paper.
 *
 * ASSIGNED means "teaches this paper's class+subject". Several teachers may
 * hold the same pair; they all see and manage its papers, and
 * `Paper.createdById` / `updatedById` record who did what.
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
  return teaches(viewer, paper);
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
      ...assignedPairs(viewer).map((pair) => ({
        classId: pair.classId,
        subjectId: pair.subjectId,
      })),
    ],
  };
}
