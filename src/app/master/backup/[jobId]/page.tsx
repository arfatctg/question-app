import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { JobProgress } from "@/components/backup/job-progress";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { jobSnapshot } from "@/lib/backup/exporter";
import { categoryLabels } from "@/lib/backup/view";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

export const metadata: Metadata = { title: "Platform backup job" };

const STAMP = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

export default async function MasterBackupJobPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  await requireMasterAccess(PERMISSIONS.settingsManage);

  const { jobId } = await params;
  const job = await db.dataTransferJob.findFirst({
    where: { id: jobId, scope: "PLATFORM", institutionId: null },
  });
  if (!job) notFound();

  const categories = Object.entries(categoryLabels("PLATFORM")).map(
    ([key, label]) => ({ key, label }),
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={job.kind === "BACKUP" ? "Platform backup" : "Platform restore"}
        description={`Started ${STAMP.format(job.createdAt)} by the platform team. You can leave this page — the job keeps going and is listed under History.`}
        actions={
          <Button asChild variant="outline">
            <Link href="/master/backup">
              <ArrowLeft />
              Back to Backup &amp; restore
            </Link>
          </Button>
        }
      />

      <JobProgress
        initial={jobSnapshot(job)}
        categories={categories}
        backHref="/master/backup"
      />
    </div>
  );
}
