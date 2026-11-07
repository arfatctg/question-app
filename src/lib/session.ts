import type { Session } from "next-auth";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import type { PermissionKey } from "@/lib/permissions";

export async function requireUser(callbackUrl = "/home") {
  const session = await auth();
  if (!session?.user?.id) {
    redirect(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }
  return session;
}

export async function requirePlatformAdmin() {
  const session = await requireUser("/master");
  if (!session.user.isPlatformAdmin) {
    redirect("/home");
  }
  return session;
}

export function canMaster(session: Session | null, permission?: PermissionKey) {
  if (!session?.user?.id) return false;
  if (session.user.isPlatformAdmin) return true;
  const permissions = session.user.platformAccess?.permissions;
  if (!permissions) return false;
  if (!permission) return Object.keys(permissions).length > 0;
  return Boolean(permissions[permission]);
}

/** Gates every master screen and action; `permission` is required for mutations. */
export async function requireMasterAccess(permission?: PermissionKey) {
  const session = await requireUser("/master");
  if (canMaster(session, permission)) return session;
  if (!canMaster(session)) redirect("/home");
  redirect("/master?denied=1");
}
