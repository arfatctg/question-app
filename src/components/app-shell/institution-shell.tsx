import { brandForeground } from "@/lib/color";
import { PERMISSIONS } from "@/lib/permissions";
import { loadSubscription } from "@/lib/subscription";
import { subscriptionNotice } from "@/lib/subscription-status";
import { can, type TenantContext } from "@/lib/tenant";
import { AppShell, type ShellNotice } from "./app-shell";
import { institutionNav } from "./navigation";

export async function InstitutionShell({
  tenant,
  children,
}: {
  tenant: TenantContext;
  children: React.ReactNode;
}) {
  const nav = institutionNav.filter(
    (item) => !item.permission || can(tenant, item.permission),
  );
  const brandColor = tenant.institution.brandColor;

  const subscription = await loadSubscription(tenant.institution.id);
  const notice = subscriptionNotice(subscription);
  const canViewSubscription = can(tenant, PERMISSIONS.subscriptionView);
  const shellNotice: ShellNotice | null = notice
    ? {
        ...notice,
        ...(canViewSubscription
          ? { href: "/settings/subscription", cta: "View plan" }
          : {}),
      }
    : null;

  return (
    <AppShell
      nav={nav}
      brandName="Question Paper"
      badge="Institution"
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
