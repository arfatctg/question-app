import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { loadSubscription } from "@/lib/subscription";
import { effectiveStatus, usagePercent } from "@/lib/subscription-status";
import { can, requireTenant } from "@/lib/tenant";
import { TwoFactorCard } from "./two-factor-card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Profile") };
}

export default async function ProfilePage() {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const user = await db.user.findUnique({
    where: { id: tenant.user.id },
    select: {
      name: true,
      email: true,
      twoFactorEnabled: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });
  if (!user) redirect("/login");

  const canViewSubscription = can(tenant, PERMISSIONS.subscriptionView);
  const summary = canViewSubscription
    ? await loadSubscription(tenant.institution.id)
    : null;
  const status = summary ? effectiveStatus(summary) : null;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Profile")}
        description={t("Your account details and sign-in security.")}
      />

      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <div className="rounded-card bg-card p-6">
          <h2 className="text-lg font-semibold">{t("Account")}</h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {t("Name")}
              </dt>
              <dd className="mt-1 text-sm font-medium">{user.name ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {t("Email")}
              </dt>
              <dd className="mt-1 truncate text-sm">{user.email}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {t("Role at {institution}", {
                  institution: tenant.institution.name,
                })}
              </dt>
              <dd className="mt-1 text-sm">
                {tenant.user.isPlatformAdmin && tenant.isSupport
                  ? t("Platform admin (support)")
                  : (tenant.membership?.roleName ?? t("No role"))}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {t("Member since")}
              </dt>
              <dd className="mt-1 text-sm">
                {formatDate(locale, user.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {t("Last sign-in")}
              </dt>
              <dd className="mt-1 text-sm">
                {user.lastLoginAt
                  ? formatDate(locale, user.lastLoginAt)
                  : t("This is your first session")}
              </dd>
            </div>
          </dl>
          <p className="mt-6 rounded-2xl bg-white/70 px-4 py-3 text-sm text-muted-foreground">
            {t(
              "Changing your password here is coming soon. If you need to reset it now, sign out and use “Forgot password” on the sign-in page.",
            )}
          </p>
        </div>

        <TwoFactorCard enabled={user.twoFactorEnabled} />
      </div>

      {canViewSubscription ? (
        <div className="rounded-card bg-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">{t("Subscription")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("Plan for {institution}.", {
                  institution: tenant.institution.name,
                })}
              </p>
            </div>
            <Link
              href="/settings/subscription"
              className="inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
            >
              {t("View plan")}
              <ArrowRight className="size-4" />
            </Link>
          </div>

          {summary ? (
            <>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    status === "ACTIVE"
                      ? "success"
                      : status === "TRIAL"
                        ? "brand"
                        : "warning"
                  }
                >
                  {status === "ACTIVE"
                    ? t("Active")
                    : status === "TRIAL"
                      ? t("Trial")
                      : t("Needs attention")}
                </Badge>
                <span className="text-sm font-medium">
                  {summary.planName}
                </span>
                <span className="text-sm text-muted-foreground">
                  {summary.status === "TRIAL" && summary.trialEndsAt
                    ? t("trial until {date}", {
                        date: formatDate(locale, summary.trialEndsAt),
                      })
                    : t("renews {date}", {
                        date: formatDate(locale, summary.currentPeriodEnd),
                      })}
                </span>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl bg-white/70 px-4 py-3">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {t("Questions")}
                  </p>
                  <p className="mt-1 text-sm tabular-nums">
                    {summary.questionCount.toLocaleString("en-US")}
                    {summary.maxQuestions === null
                      ? ` · ${t("unlimited")}`
                      : ` / ${summary.maxQuestions.toLocaleString("en-US")}`}
                  </p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-alt">
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{
                        width: `${usagePercent(summary.questionCount, summary.maxQuestions)}%`,
                      }}
                    />
                  </div>
                </div>
                <div className="rounded-2xl bg-white/70 px-4 py-3">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {t("Staff accounts")}
                  </p>
                  <p className="mt-1 text-sm tabular-nums">
                    {summary.staffCount.toLocaleString("en-US")}
                    {summary.maxStaff === null
                      ? ` · ${t("unlimited")}`
                      : ` / ${summary.maxStaff.toLocaleString("en-US")}`}
                  </p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-alt">
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{
                        width: `${usagePercent(summary.staffCount, summary.maxStaff)}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              {t("No active plan is on record for this institution yet.")}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
