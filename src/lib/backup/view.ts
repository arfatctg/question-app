import type { DataTransferJob } from "@prisma/client";

import type { CategoryChoice } from "@/components/backup/category-picker";
import type { HistoryRow } from "@/components/backup/history-table";
import { formatDateTime } from "@/i18n/format";
import type { Locale } from "@/i18n/locales";
import { categoriesForScope } from "@/lib/backup/categories";
import { formatBytes } from "@/lib/backup/format";
import type { TransferScope } from "@/lib/backup/types";

export function categoryChoices(scope: TransferScope): CategoryChoice[] {
  return categoriesForScope(scope).map((category) => ({
    key: category.key,
    label: category.label,
    description: category.description,
    group: category.group,
    dependsOn: [...category.dependsOn],
  }));
}

export function categoryLabels(scope: TransferScope) {
  return Object.fromEntries(
    categoriesForScope(scope).map((category) => [category.key, category.label]),
  );
}

function categoryKeys(job: DataTransferJob): string[] {
  return Array.isArray(job.categories) ? (job.categories as string[]) : [];
}

export function historyRow(job: DataTransferJob, locale: Locale): HistoryRow {
  return {
    id: job.id,
    kind: job.kind,
    status: job.status,
    phase: job.phase,
    categories: categoryKeys(job),
    createdAtLabel: formatDateTime(locale, job.createdAt),
    fileName: job.fileName,
    fileSizeLabel: formatBytes(job.fileSize),
    error: job.error,
    downloadReady:
      job.kind === "BACKUP" && job.status === "SUCCEEDED" && Boolean(job.filePath),
  };
}
