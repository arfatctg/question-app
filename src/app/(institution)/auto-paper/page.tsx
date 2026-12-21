import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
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

  const classes = await db.class.findMany({
    where: { isActive: true },
    orderBy: { level: "asc" },
    select: {
      id: true,
      name: true,
      nameBn: true,
      level: true,
    },
  });

  return <AutoPaperWizard classes={classes} />;
}
