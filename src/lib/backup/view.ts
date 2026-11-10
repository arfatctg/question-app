import type { DataTransferJob } from "@prisma/client";

import type { CategoryChoice } from "@/components/backup/category-picker";
import type { HistoryRow } from "@/components/backup/history-table";
import { categoriesForScope } from "@/lib/backup/categories";
import { formatBytes } from "@/lib/backup/format";
import type { TransferScope } from "@/lib/backup/types";

const STAMP = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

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

export function historyRow(job: DataTransferJob): HistoryRow {
  return {
    id: job.id,
    kind: job.kind,
    status: job.status,
    phase: job.phase,
    categories: categoryKeys(job),
    createdAtLabel: STAMP.format(job.createdAt),
    fileName: job.fileName,
    fileSizeLabel: formatBytes(job.fileSize),
    error: job.error,
    downloadReady:
      job.kind === "BACKUP" && job.status === "SUCCEEDED" && Boolean(job.filePath),
  };
}
