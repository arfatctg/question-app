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
import { requirePermission, requireTenant } from "@/lib/tenant";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Backup job") };
}

export default async function BackupJobPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  requirePermission(tenant, PERMISSIONS.settingsManage);

  const { jobId } = await params;
  const job = await db.dataTransferJob.findFirst({
    where: { id: jobId, institutionId: tenant.institution.id },
  });
  if (!job) notFound();

  const categories = Object.entries(categoryLabels("INSTITUTION")).map(
    ([key, label]) => ({ key, label }),
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={job.kind === "BACKUP" ? t("Backup") : t("Restore")}
        description={t(
          "Started {date} for {institution}. You can leave this page — the job keeps going and is listed under History.",
          {
            date: formatDateTime(locale, job.createdAt),
            institution: tenant.institution.name,
          },
        )}
        actions={
          <Button asChild variant="outline">
            <Link href="/settings/backup">
              <ArrowLeft />
              {t("Back to Backup & restore")}
            </Link>
          </Button>
        }
      />

      <JobProgress
        initial={jobSnapshot(job)}
        categories={categories}
        backHref="/settings/backup"
      />
    </div>
  );
}
