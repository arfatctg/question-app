import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  CreditCard,
  DatabaseBackup,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { PERMISSIONS } from "@/lib/permissions";
import { loadSubscription } from "@/lib/subscription";
import {
  effectiveStatus,
  formatDate,
} from "@/lib/subscription-status";
import { can, requireTenant } from "@/lib/tenant";

export const metadata: Metadata = {
  title: "Setting",
};

function SettingsCard({
  href,
  icon: Icon,
  title,
  description,
  action,
  children,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action: string;
  children?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group flex flex-col gap-4 rounded-card bg-card p-6 transition hover:bg-surface-alt"
    >
      <span className="flex size-11 items-center justify-center rounded-full bg-white">
        <Icon className="size-5" />
      </span>
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
      <span className="mt-auto inline-flex items-center gap-2 text-sm font-medium">
        {action}
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

export default async function SettingsPage() {
  const tenant = await requireTenant();
  const canManageStaff = can(tenant, PERMISSIONS.staffManage);
  const canManageSettings = can(tenant, PERMISSIONS.settingsManage);
  const canViewInstitution = can(tenant, PERMISSIONS.institutionView);
  const canViewSubscription = can(tenant, PERMISSIONS.subscriptionView);
  const summary = canViewSubscription
    ? await loadSubscription(tenant.institution.id)
    : null;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Setting"
        description={`Theme, staff accounts, subscription and paper defaults for ${tenant.institution.name}.`}
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {canManageStaff ? (
          <SettingsCard
            href="/settings/team"
            icon={Users}
            title="Team & permissions"
            description="Invite admins and teachers, review pending invitations and manage who has access."
            action="Manage team"
          />
        ) : null}

        {canViewInstitution ? (
          <SettingsCard
            href="/institute"
            icon={Building2}
            title="Institute & branding"
            description="Name, contact details, logo and the brand colour used across your dashboard and papers."
            action="Edit institute"
          >
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span
                className="size-3 rounded-full"
                style={{ backgroundColor: tenant.institution.brandColor }}
              />
              <span className="font-mono text-xs">
                {tenant.institution.brandColor.toUpperCase()}
              </span>
              <span>·</span>
              <span className="font-mono text-xs">
                {tenant.institution.code}
              </span>
            </div>
          </SettingsCard>
        ) : null}

        {canViewSubscription ? (
          <SettingsCard
            href="/settings/subscription"
            icon={CreditCard}
            title="Subscription"
            description="Plan, renewal date, usage limits and what happens when a limit is reached."
            action="View plan"
          >
            {summary ? (
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <Badge
                  variant={
                    effectiveStatus(summary) === "ACTIVE" ? "success" : "brand"
                  }
                >
                  {effectiveStatus(summary) === "ACTIVE"
                    ? "Active"
                    : effectiveStatus(summary) === "TRIAL"
                      ? "Trial"
                      : "Needs attention"}
                </Badge>
                <span>
                  {summary.planName} · renews{" "}
                  {formatDate(
                    summary.status === "TRIAL" && summary.trialEndsAt
                      ? summary.trialEndsAt
                      : summary.currentPeriodEnd,
                  )}
                </span>
              </div>
            ) : (
              <Badge variant="warning">No active plan</Badge>
            )}
          </SettingsCard>
        ) : null}

        {canManageSettings ? (
          <SettingsCard
            href="/settings/backup"
            icon={DatabaseBackup}
            title="Backup & restore"
            description="Take a copy of your questions, exams, papers, staff and settings — or bring one back."
            action="Open backup"
          >
            <p className="text-sm text-muted-foreground">
              Restore replaces the categories you choose and never duplicates them.
            </p>
          </SettingsCard>
        ) : null}
      </div>
    </div>
  );
}
