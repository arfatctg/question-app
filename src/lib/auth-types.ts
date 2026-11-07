import type { PermissionScope } from "@prisma/client";

export type SessionMembership = {
  id: string;
  institutionId: string;
  institutionName: string;
  institutionSlug: string;
  roleKey: string | null;
  roleName: string | null;
  permissions: Record<string, PermissionScope>;
};

export type PlatformAccess = {
  roleId: string;
  roleKey: string;
  roleName: string;
  permissions: Record<string, PermissionScope>;
};
