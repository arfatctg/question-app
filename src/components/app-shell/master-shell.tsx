import type { Session } from "next-auth";
import { getT } from "@/i18n/server";
import { getBranding } from "@/lib/branding";
import { db } from "@/lib/db";
import { getBooksEnabled } from "@/lib/platform-settings";
import { canMaster } from "@/lib/session";
import { AppShell } from "./app-shell";
import { masterNav, type ShellNavItem } from "./navigation";

export async function MasterShell({
  session,
  children,
}: {
  session: Session;
  children: React.ReactNode;
}) {
  const [branding, booksEnabled, t, pendingPayments, openTickets] =
    await Promise.all([
      getBranding(),
      getBooksEnabled(),
      getT(),
      db.payment.count({ where: { status: "PENDING" } }),
      db.supportTicket
        .count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] } } })
        .catch(() => 0),
    ]);
  const nav: ShellNavItem[] = masterNav
    .filter(
      (item) =>
        (!item.permission || canMaster(session, item.permission)) &&
        (booksEnabled || item.href !== "/master/books"),
    )
    .map((item) => ({
      ...item,
      label: t(item.label),
      badgeCount:
        item.href === "/master/subscriptions"
          ? pendingPayments
          : item.href === "/master/support"
            ? openTickets
            : undefined,
    }));

  return (
    <AppShell
      nav={nav}
      brandName={branding.name}
      brandLogoUrl={branding.logoUrl}
      badge={session.user.platformAccess?.roleName ?? t("Master")}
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
