import type { Session } from "next-auth";
import { getBranding } from "@/lib/branding";
import { getBooksEnabled } from "@/lib/platform-settings";
import { canMaster } from "@/lib/session";
import { AppShell } from "./app-shell";
import { masterNav } from "./navigation";

export async function MasterShell({
  session,
  children,
}: {
  session: Session;
  children: React.ReactNode;
}) {
  const [branding, booksEnabled] = await Promise.all([
    getBranding(),
    getBooksEnabled(),
  ]);
  const nav = masterNav.filter(
    (item) =>
      (!item.permission || canMaster(session, item.permission)) &&
      (booksEnabled || item.href !== "/master/books"),
  );

  return (
    <AppShell
      nav={nav}
      brandName={branding.name}
      brandLogoUrl={branding.logoUrl}
      badge={session.user.platformAccess?.roleName ?? "Master"}
      searchPlaceholder="Search institutions, questions…"
      variant="master"
      user={{
        name: session.user.name ?? session.user.email ?? "Admin",
        email: session.user.email ?? "",
        isPlatformAdmin: session.user.isPlatformAdmin,
      }}
    >
      {children}
    </AppShell>
  );
}
