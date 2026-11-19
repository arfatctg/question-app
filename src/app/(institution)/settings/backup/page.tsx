import type { Metadata } from "next";

import { BackupWorkspace } from "@/components/backup/backup-workspace";
import { HistoryTable } from "@/components/backup/history-table";
import { RestorePanel } from "@/components/backup/restore-panel";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { getLocale, getT } from "@/i18n/server";
import { categoryChoices, categoryLabels, historyRow } from "@/lib/backup/view";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireWriteAccess } from "@/lib/subscription-access";
import { requirePermission, requireTenant } from "@/lib/tenant";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Backup & restore") };
}

export default async function BackupPage() {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  requirePermission(tenant, PERMISSIONS.settingsManage);

  const [jobs, write] = await Promise.all([
    db.dataTransferJob.findMany({
      where: { institutionId: tenant.institution.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    requireWriteAccess(tenant.institution.id),
  ]);

  const choices = categoryChoices("INSTITUTION");
  const labels = categoryLabels("INSTITUTION");

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Backup & restore")}
        description={t(
          "Take a copy of your questions, exams, papers, templates, staff and settings in one file — then restore it here later, or on another server.",
        )}
      />

      <BackupWorkspace
        scope="INSTITUTION"
        choices={choices}
        restore={
          write.ok ? (
            <RestorePanel scope="INSTITUTION" choices={choices} />
          ) : (
            <Card className="flex flex-col gap-3 p-5">
              <h2 className="text-lg font-semibold tracking-tight">
                {t("Restore from a backup")}
              </h2>
              <p className="text-sm text-muted-foreground">{write.error}</p>
              <p className="text-sm text-muted-foreground">
                {t(
                  "Backups can still be taken and downloaded while the workspace is read-only.",
                )}
              </p>
            </Card>
          )
        }
        history={
          <HistoryTable
            jobs={jobs.map((job) => historyRow(job, locale))}
            basePath="/settings/backup"
            categoryLabels={labels}
          />
        }
      />
    </div>
  );
}
