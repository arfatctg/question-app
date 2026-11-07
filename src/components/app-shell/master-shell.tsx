import type { Session } from "next-auth";
import { canMaster } from "@/lib/session";
import { AppShell } from "./app-shell";
import { masterNav } from "./navigation";

export function MasterShell({
  session,
  children,
}: {
  session: Session;
  children: React.ReactNode;
}) {
  const nav = masterNav.filter(
    (item) => !item.permission || canMaster(session, item.permission),
  );

  return (
    <AppShell
      nav={nav}
      brandName="Question Paper"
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
