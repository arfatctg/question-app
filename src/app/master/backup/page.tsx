import type { Metadata } from "next";

import { BackupWorkspace } from "@/components/backup/backup-workspace";
import { HistoryTable } from "@/components/backup/history-table";
import { RestorePanel } from "@/components/backup/restore-panel";
import { PageHeader } from "@/components/ui/page-header";
import { categoryChoices, categoryLabels, historyRow } from "@/lib/backup/view";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

export const metadata: Metadata = { title: "Platform backup" };

export default async function MasterBackupPage() {
  await requireMasterAccess(PERMISSIONS.settingsManage);

  const jobs = await db.dataTransferJob.findMany({
    where: { scope: "PLATFORM", institutionId: null },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  const choices = categoryChoices("PLATFORM");
  const labels = categoryLabels("PLATFORM");

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Backup & restore"
        description="Back up the platform's taxonomy, books, global question bank, plans and settings — and, if you tick it, every institute's own content. Restoring replaces what the file holds."
      />

      <BackupWorkspace
        scope="PLATFORM"
        choices={choices}
        restore={<RestorePanel scope="PLATFORM" choices={choices} />}
        history={
          <HistoryTable
            jobs={jobs.map(historyRow)}
            basePath="/master/backup"
            categoryLabels={labels}
          />
        }
      />
    </div>
  );
}
