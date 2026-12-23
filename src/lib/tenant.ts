import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import type { SessionMembership } from "@/lib/auth-types";
import { db } from "@/lib/db";
import { readEnabledClassLevels } from "@/lib/institution-types";
import {
  hasPermission,
  type PermissionKey,
  type PermissionMap,
} from "@/lib/permissions";

export { assertSameInstitution } from "@/lib/tenant-scope";

export const ACTIVE_INSTITUTION_COOKIE = "qi_institution";
export const SUPPORT_INSTITUTION_COOKIE = "qi_support_institution";

export type TenantInstitution = {
  id: string;
  name: string;
  slug: string;
  code: string;
  brandColor: string;
  logoUrl: string | null;
  enabledClassLevels?: number[] | null;
};

export type TeachingAssignmentPair = {
  classId: string;
  subjectId: string;
};

export type TenantContext = {
  user: {
    id: string;
    name: string;
    email: string;
    isPlatformAdmin: boolean;
  };
  memberships: SessionMembership[];
  membership: SessionMembership | null;
  institution: TenantInstitution;
  isSupport: boolean;
  teachingAssignments: TeachingAssignmentPair[];
};

const institutionSelect = {
  id: true,
  name: true,
  slug: true,
  code: true,
  brandColor: true,
  logoUrl: true,
  settings: true,
} as const;

function toTenantInstitution(row: {
  id: string;
  name: string;
  slug: string;
  code: string;
  brandColor: string;
  logoUrl: string | null;
  settings: unknown;
}): TenantInstitution {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    code: row.code,
    brandColor: row.brandColor,
    logoUrl: row.logoUrl,
    enabledClassLevels: readEnabledClassLevels(row.settings),
  };
}

export const getSession = cache(() => auth());

export const getTenantContext = cache(
  async (): Promise<TenantContext | null> => {
    const session = await auth();
    if (!session?.user?.id) return null;

    const cookieStore = await cookies();
    const user = {
      id: session.user.id,
      name: session.user.name ?? session.user.email ?? "User",
      email: session.user.email ?? "",
      isPlatformAdmin: session.user.isPlatformAdmin,
    };

    if (session.user.isPlatformAdmin) {
      const supportId = cookieStore.get(SUPPORT_INSTITUTION_COOKIE)?.value;
      if (supportId) {
        const institution = await db.institution.findFirst({
          where: { id: supportId, deletedAt: null },
          select: institutionSelect,
        });
        if (institution) {
          return {
            user,
            memberships: session.memberships,
            membership: null,
            institution: toTenantInstitution(institution),
            isSupport: true,
            teachingAssignments: [],
          };
        }
      }
    }

    const memberships = session.memberships;
    if (!memberships.length) return null;

    const activeId = cookieStore.get(ACTIVE_INSTITUTION_COOKIE)?.value;
    const preferred =
      memberships.find((item) => item.institutionId === activeId) ??
      memberships[0];

    const [institution, teachingAssignments] = await Promise.all([
      db.institution.findFirst({
        where: {
          id: preferred.institutionId,
          status: "ACTIVE",
          deletedAt: null,
        },
        select: institutionSelect,
      }),
      db.teachingAssignment.findMany({
        where: { membershipId: preferred.id },
        select: { classId: true, subjectId: true },
      }),
    ]);

    if (!institution) return null;

    return {
      user,
      memberships,
      membership: preferred,
      institution: toTenantInstitution(institution),
      isSupport: false,
      teachingAssignments,
    };
  },
);

/**
 * The one way to build an access viewer. Every scope decision for exams and
 * papers depends on these teaching assignments, so they must never be dropped.
 */
export function tenantViewer(tenant: TenantContext) {
  return {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
    assignments: tenant.teachingAssignments,
  };
}

export async function requireTenant() {
  const tenant = await getTenantContext();
  if (!tenant) {
    const session = await auth();
    redirect(session?.user ? "/no-access" : "/login?callbackUrl=/home");
  }
  return tenant;
}

export function can(
  tenant: TenantContext,
  permission: PermissionKey | PermissionMap,
) {
  if (tenant.user.isPlatformAdmin) return true;
  if (typeof permission === "string") {
    return hasPermission(tenant.membership?.permissions, permission);
  }
  return Object.keys(permission).some((key) =>
    hasPermission(tenant.membership?.permissions, key as PermissionKey),
  );
}

export function requirePermission(
  tenant: TenantContext,
  permission: PermissionKey,
) {
  if (!can(tenant, permission)) {
    redirect("/home?denied=1");
  }
}

