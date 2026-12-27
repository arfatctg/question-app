import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FeatureLocked } from "@/components/institution/result-card-locked";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { filterClassesByEnabledLevels } from "@/lib/institution-types";
import { PERMISSIONS } from "@/lib/permissions";
import { hasAutoGenerateAccess } from "@/lib/result-card-access";
import { can, requireTenant } from "@/lib/tenant";
import { AutoPaperWizard } from "./auto-paper-wizard";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Auto Generate Paper") };
}

export default async function AutoPaperPage() {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.paperCreate)) {
    redirect("/home?denied=1");
  }
  if (!(await hasAutoGenerateAccess(tenant.institution.id))) {
    return (
      <FeatureLocked
        title="Auto Generate Paper is locked"
        description="Your current trial or plan does not include Auto Generate Paper. Upgrade your plan to unlock it."
      />
    );
  }

  const classes = filterClassesByEnabledLevels(
    await db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: {
        id: true,
        name: true,
        nameBn: true,
        level: true,
      },
    }),
    tenant.institution.enabledClassLevels,
  );

  return <AutoPaperWizard classes={classes} />;
}
