"use client";

import Link from "next/link";
import { Download, ExternalLink, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { deleteJob } from "@/lib/backup-actions";

export type HistoryRow = {
  id: string;
  kind: "BACKUP" | "RESTORE";
  status: string;
  phase: string;
  categories: string[];
  createdAtLabel: string;
  fileName: string | null;
  fileSizeLabel: string | null;
  error: string | null;
  downloadReady: boolean;
};

type HistoryTableProps = {
  jobs: HistoryRow[];
  basePath: string;
  categoryLabels: Record<string, string>;
};

function statusBadge(job: HistoryRow) {
  if (job.status === "SUCCEEDED") return { variant: "success" as const, text: "Completed" };
  if (job.status === "FAILED") return { variant: "danger" as const, text: "Stopped" };
  if (job.status === "CANCELLED") return { variant: "muted" as const, text: "Cancelled" };
  if (job.status === "RUNNING") return { variant: "brand" as const, text: "Running" };
  if (job.kind === "RESTORE" && job.phase === "prepare") {
    return { variant: "warning" as const, text: "Uploaded" };
  }
  return { variant: "outline" as const, text: "Queued" };
}

export function HistoryTable({ jobs, basePath, categoryLabels }: HistoryTableProps) {
  if (jobs.length === 0) {
    return (
      <EmptyState
        title="No backups yet"
        description="Backups and restores you run are listed here with a link to download or delete each file."
      />
    );
  }

  return (
    <Card className="overflow-hidden p-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>What</TableHead>
            <TableHead>When</TableHead>
            <TableHead>Categories</TableHead>
            <TableHead>Size</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {jobs.map((job) => {
            const badge = statusBadge(job);
            return (
              <TableRow key={job.id}>
                <TableCell>
                  <span className="font-medium">
                    {job.kind === "BACKUP" ? "Backup" : "Restore"}
                  </span>
                  {job.fileName ? (
                    <span className="block truncate text-xs text-muted-foreground">
                      {job.fileName}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                  {job.createdAtLabel}
                </TableCell>
                <TableCell className="max-w-64">
                  <span className="line-clamp-2 text-xs text-muted-foreground">
                    {job.categories
                      .map((key) => categoryLabels[key] ?? key)
                      .join(", ") || "—"}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                  {job.fileSizeLabel ?? "—"}
                </TableCell>
                <TableCell>
                  <Badge variant={badge.variant}>{badge.text}</Badge>
                  {job.error ? (
                    <span className="mt-1 block max-w-48 truncate text-xs text-muted-foreground">
                      {job.error}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <Button asChild variant="ghost" size="icon-sm">
                      <Link href={`${basePath}/${job.id}`} aria-label="Open this job">
                        <ExternalLink />
                      </Link>
                    </Button>
                    {job.downloadReady ? (
                      <Button asChild variant="ghost" size="icon-sm">
                        <a
                          href={`/api/backup/jobs/${job.id}/download`}
                          aria-label="Download this backup"
                        >
                          <Download />
                        </a>
                      </Button>
                    ) : null}
                    <form
                      action={deleteJob}
                      onSubmit={(event) => {
                        if (
                          !window.confirm(
                            "Delete this job and its file? The data itself is not touched.",
                          )
                        ) {
                          event.preventDefault();
                        }
                      }}
                    >
                      <input type="hidden" name="jobId" value={job.id} />
                      <Button
                        type="submit"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Delete this job"
                        disabled={job.status === "RUNNING"}
                      >
                        <Trash2 />
                      </Button>
                    </form>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
