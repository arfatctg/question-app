import { getT } from "@/i18n/server";
import { getBranding } from "@/lib/branding";
import { brandForeground } from "@/lib/color";
import { PERMISSIONS } from "@/lib/permissions";
import { getBooksEnabled } from "@/lib/platform-settings";
import { loadSubscription } from "@/lib/subscription";
import { subscriptionNotice } from "@/lib/subscription-status";
import { can, type TenantContext } from "@/lib/tenant";
import { AppShell, type ShellNotice } from "./app-shell";
import { institutionNav, type ShellNavItem } from "./navigation";

export async function InstitutionShell({
  tenant,
  children,
}: {
  tenant: TenantContext;
  children: React.ReactNode;
}) {
  const [branding, booksEnabled, subscription, t] = await Promise.all([
    getBranding(),
    getBooksEnabled(),
    loadSubscription(tenant.institution.id),
    getT(),
  ]);
  const nav: ShellNavItem[] = institutionNav
    .filter(
      (item) =>
        (!item.permission || can(tenant, item.permission)) &&
        (booksEnabled || item.href !== "/books"),
    )
    .map((item) => ({ ...item, label: t(item.label) }));
  const brandColor = tenant.institution.brandColor;

  const notice = subscriptionNotice(subscription);
  const canViewSubscription = can(tenant, PERMISSIONS.subscriptionView);
  const shellNotice: ShellNotice | null = notice
    ? {
        ...notice,
        ...(canViewSubscription
          ? { href: "/settings/subscription", cta: "View plan" as const }
          : {}),
      }
    : null;

  return (
    <AppShell
      nav={nav}
      brandName={branding.name}
      brandLogoUrl={branding.logoUrl}
      badge={t("Institution")}
      searchPlaceholder="Search questions, papers…"
      variant="institution"
      notice={shellNotice}
      user={{
        name: tenant.user.name,
        email: tenant.user.email,
        isPlatformAdmin: tenant.user.isPlatformAdmin,
      }}
      tenant={{
        institution: {
          id: tenant.institution.id,
          name: tenant.institution.name,
          brandColor,
          brandForeground: brandForeground(brandColor),
          logoUrl: tenant.institution.logoUrl,
        },
        memberships: tenant.memberships.map((membership) => ({
          institutionId: membership.institutionId,
          institutionName: membership.institutionName,
        })),
        isSupport: tenant.isSupport,
      }}
    >
      {children}
    </AppShell>
  );
}
