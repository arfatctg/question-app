import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { JobProgress } from "@/components/backup/job-progress";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { jobSnapshot } from "@/lib/backup/exporter";
import { categoryLabels } from "@/lib/backup/view";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Platform backup job") };
}

export default async function MasterBackupJobPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const t = await getT();
  const locale = await getLocale();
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
        title={job.kind === "BACKUP" ? t("Platform backup") : t("Platform restore")}
        description={t("Started {date} by the platform team. You can leave this page — the job keeps going and is listed under History.", {
          date: formatDateTime(locale, job.createdAt),
        })}
        actions={
          <Button asChild variant="outline">
            <Link href="/master/backup">
              <ArrowLeft />
              {t("Back to Backup & restore")}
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
