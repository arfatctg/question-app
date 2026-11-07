import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import type { SessionMembership } from "@/lib/auth-types";
import { db } from "@/lib/db";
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
};

const institutionSelect = {
  id: true,
  name: true,
  slug: true,
  code: true,
  brandColor: true,
  logoUrl: true,
} as const;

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
            institution,
            isSupport: true,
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

    const institution = await db.institution.findFirst({
      where: {
        id: preferred.institutionId,
        status: "ACTIVE",
        deletedAt: null,
      },
      select: institutionSelect,
    });

    if (!institution) return null;

    return {
      user,
      memberships,
      membership: preferred,
      institution,
      isSupport: false,
    };
  },
);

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

