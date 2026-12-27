import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TwoFactorCard } from "@/app/(institution)/profile/two-factor-card";
import { ChangePasswordCard } from "@/components/auth/change-password-card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { requireMasterAccess } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Profile") };
}

export default async function MasterProfilePage() {
  const session = await requireMasterAccess();
  const [t, locale] = await Promise.all([getT(), getLocale()]);

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: {
      name: true,
      email: true,
      isPlatformAdmin: true,
      twoFactorEnabled: true,
      lastLoginAt: true,
      createdAt: true,
      platformRole: { select: { name: true } },
    },
  });
  if (!user) redirect("/login");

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
                {t("Role")}
              </dt>
              <dd className="mt-1">
                {user.isPlatformAdmin ? (
                  <Badge variant="brand">{t("Super admin")}</Badge>
                ) : (
                  <Badge variant="outline">
                    {user.platformRole?.name ?? t("Platform staff")}
                  </Badge>
                )}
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
        </div>

        <TwoFactorCard enabled={user.twoFactorEnabled} />
      </div>

      <ChangePasswordCard />
    </div>
  );
}
