import type { PermissionScope } from "@prisma/client";

export const PERMISSIONS = {
  institutionView: "institution.view",
  institutionManage: "institution.manage",
  institutionPasswordManage: "institution.password_manage",
  staffView: "staff.view",
  staffManage: "staff.manage",
  roleView: "role.view",
  roleManage: "role.manage",
  taxonomyView: "taxonomy.view",
  taxonomyManage: "taxonomy.manage",
  questionView: "question.view",
  questionCreate: "question.create",
  questionUpdate: "question.update",
  questionDelete: "question.delete",
  questionPublish: "question.publish",
  questionImport: "question.import",
  questionGenerate: "question.generate",
  examView: "exam.view",
  examCreate: "exam.create",
  examUpdate: "exam.update",
  examDelete: "exam.delete",
  studentView: "student.view",
  studentManage: "student.manage",
  resultView: "result.view",
  resultManage: "result.manage",
  paperView: "paper.view",
  paperCreate: "paper.create",
  paperUpdate: "paper.update",
  paperDelete: "paper.delete",
  paperFinalize: "paper.finalize",
  paperExport: "paper.export",
  libraryView: "library.view",
  libraryManage: "library.manage",
  bookView: "book.view",
  bookManage: "book.manage",
  bookReport: "book.report",
  subscriptionView: "subscription.view",
  subscriptionManage: "subscription.manage",
  paymentView: "payment.view",
  paymentManage: "payment.manage",
  auditView: "audit.view",
  settingsView: "settings.view",
  settingsManage: "settings.manage",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export type PermissionMap = Record<string, PermissionScope>;

export function hasPermission(
  permissions: PermissionMap | undefined,
  key: PermissionKey,
) {
  return Boolean(permissions?.[key]);
}

export function permissionScope(
  permissions: PermissionMap | undefined,
  key: PermissionKey,
): PermissionScope | null {
  return permissions?.[key] ?? null;
}
