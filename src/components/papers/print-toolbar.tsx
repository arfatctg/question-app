"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import {
  ArrowLeft,
  Download,
  FileText,
  History,
  Loader2,
  Printer,
  Share2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ShareLinkDialog,
  type ShareLinkState,
} from "@/components/papers/share-link-dialog";
import { PAPER_STATUS_LABEL } from "@/lib/exam-status";
import {
  printOptionsToQuery,
  type PaperPrintOptions,
} from "@/lib/pdf/print-options";
import {
  exportPaperPdf,
  listPaperExports,
  type PaperExportEntry,
} from "@/lib/paper-export-actions";
import type { PaperStatus, PaperType } from "@prisma/client";

type BadgeTone =
  | "default"
  | "brand"
  | "success"
  | "danger"
  | "warning"
  | "muted"
  | "outline";

const STATUS_VARIANT: Record<PaperStatus, BadgeTone> = {
  DRAFT: "muted",
  IN_PROGRESS: "warning",
  COMPLETE: "brand",
  FINALIZED: "success",
};

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatSize(bytes: number | null) {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function PrintToolbar({
  paperId,
  paperTitle,
  paperType,
  status,
  options,
  canExport,
  canShare,
  share,
  version,
}: {
  paperId: string;
  paperTitle: string;
  paperType: PaperType;
  status: PaperStatus;
  options: PaperPrintOptions;
  canExport: boolean;
  canShare: boolean;
  share: ShareLinkState;
  version: number | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [shareOpen, setShareOpen] = useState(false);
  const [exporting, startExport] = useTransition();
  const [exportsOpen, setExportsOpen] = useState(false);
  const [exportsLoading, setExportsLoading] = useState(false);
  const [exportsError, setExportsError] = useState<string | null>(null);
  const [exportList, setExportList] = useState<PaperExportEntry[]>([]);

  const loadExports = useCallback(async () => {
    setExportsLoading(true);
    setExportsError(null);
    const result = await listPaperExports(paperId);
    setExportsLoading(false);
    if (!result.ok) {
      setExportsError(result.error);
      return;
    }
    setExportList(result.exports);
  }, [paperId]);

  function updateOptions(next: Partial<PaperPrintOptions>) {
    const params = new URLSearchParams(searchParams.toString());
    const merged = { ...options, ...next };
    new URLSearchParams(printOptionsToQuery(merged)).forEach((value, key) => {
      params.set(key, value);
    });
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function handleExport() {
    startExport(async () => {
      const result = await exportPaperPdf({ paperId, options });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("PDF generated", { description: result.fileName });
      const link = document.createElement("a");
      link.href = result.url;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();

      if (exportsOpen) void loadExports();
    });
  }

  return (
    <div className="sticky top-0 z-30 border-b border-border bg-white/90 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-3 px-4 py-3">
        <Button asChild variant="ghost" size="icon-sm" aria-label="Back to builder">
          <Link href={`/papers/${paperId}/edit`}>
            <ArrowLeft />
          </Link>
        </Button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-semibold">{paperTitle}</p>
            <Badge variant={STATUS_VARIANT[status]}>
              {PAPER_STATUS_LABEL[status]}
            </Badge>
            {version ? (
              <Badge variant="outline">v{version}</Badge>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Print preview · A4{" "}
            {options.orientation === "landscape" ? "landscape" : "portrait"}
            {status === "FINALIZED" ? " · finalised version" : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={options.answers}
            onValueChange={(value) =>
              updateOptions({ answers: value as PaperPrintOptions["answers"] })
            }
          >
            <SelectTrigger className="h-9 w-[150px] shrink-0 text-xs" aria-label="Answers">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No answers</SelectItem>
              <SelectItem value="inline">Answers inline</SelectItem>
              <SelectItem value="separate">Separate answer key</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={options.labels}
            onValueChange={(value) =>
              updateOptions({ labels: value as PaperPrintOptions["labels"] })
            }
          >
            <SelectTrigger className="h-9 w-[120px] shrink-0 text-xs" aria-label="Labels">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="en">English</SelectItem>
              <SelectItem value="bn">বাংলা</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={options.numerals}
            onValueChange={(value) =>
              updateOptions({ numerals: value as PaperPrintOptions["numerals"] })
            }
          >
            <SelectTrigger className="h-9 w-[130px] shrink-0 text-xs" aria-label="Numerals">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="en">1 2 3</SelectItem>
              <SelectItem value="bn">০ ১ ২</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={String(options.columns)}
            onValueChange={(value) =>
              updateOptions({
                columns: Number(value) as PaperPrintOptions["columns"],
              })
            }
          >
            <SelectTrigger className="h-9 w-[120px] shrink-0 text-xs" aria-label="Columns">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">1 column</SelectItem>
              <SelectItem value="2">2 columns</SelectItem>
              <SelectItem value="3">3 columns</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={options.orientation}
            onValueChange={(value) =>
              updateOptions({
                orientation: value as PaperPrintOptions["orientation"],
              })
            }
          >
            <SelectTrigger
              className="h-9 w-[120px] shrink-0 text-xs"
              aria-label="Orientation"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="portrait">Portrait</SelectItem>
              <SelectItem value="landscape">Landscape</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={String(options.pages)}
            onValueChange={(value) =>
              updateOptions({
                pages: Number(value) as PaperPrintOptions["pages"],
              })
            }
          >
            <SelectTrigger className="h-9 w-[120px] shrink-0 text-xs" aria-label="Pages">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">Auto pages</SelectItem>
              <SelectItem value="1">Fit 1 page</SelectItem>
              <SelectItem value="2">Fit 2 pages</SelectItem>
              <SelectItem value="3">Fit 3 pages</SelectItem>
            </SelectContent>
          </Select>

          {paperType === "MCQ" ? (
            <label className="flex h-9 items-center gap-2 rounded-full bg-surface px-3 text-xs">
              <Checkbox
                checked={options.answerSheet}
                onCheckedChange={(checked) =>
                  updateOptions({ answerSheet: checked === true })
                }
                aria-label="Student name and roll number row"
              />
              Answer sheet
            </label>
          ) : null}

          <label className="flex h-9 items-center gap-2 rounded-full bg-surface px-3 text-xs">
            <Checkbox
              checked={options.watermark}
              onCheckedChange={(checked) =>
                updateOptions({ watermark: checked === true })
              }
              aria-label="Draft watermark"
            />
            Watermark
          </label>

          {canShare ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShareOpen(true)}
              >
                <Share2 />
                Share
              </Button>
              <ShareLinkDialog
                paperId={paperId}
                open={shareOpen}
                onOpenChange={setShareOpen}
                initial={share}
                currentOptions={options}
              />
            </>
          ) : null}

          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer />
            Print
          </Button>

          {canExport ? (
            <>
              <Button
                variant="brand"
                size="sm"
                onClick={handleExport}
                disabled={exporting}
              >
                {exporting ? <Loader2 className="animate-spin" /> : <Download />}
                {exporting ? "Generating…" : "Export PDF"}
              </Button>

              <Dialog
                open={exportsOpen}
                onOpenChange={(open) => {
                  setExportsOpen(open);
                  if (open) void loadExports();
                }}
              >
                <DialogTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <History />
                    Exports
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-xl">
                  <DialogHeader>
                    <DialogTitle>Export history</DialogTitle>
                    <DialogDescription>
                      Generated PDFs for this paper. Download links expire after
                      10 minutes.
                    </DialogDescription>
                  </DialogHeader>

                  {exportsLoading ? (
                    <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" />
                      Loading exports…
                    </p>
                  ) : exportsError ? (
                    <p className="py-6 text-sm text-destructive">{exportsError}</p>
                  ) : exportList.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      No PDFs have been exported yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {exportList.map((entry) => (
                        <li
                          key={entry.id}
                          className="flex items-center gap-3 py-3"
                        >
                          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface">
                            <FileText className="size-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">
                              {entry.fileName ?? "Question paper.pdf"}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {dateFormat.format(new Date(entry.createdAt))}
                              {entry.version ? ` · v${entry.version}` : ""}
                              {` · ${formatSize(entry.sizeBytes)}`}
                              {entry.requestedByName
                                ? ` · ${entry.requestedByName}`
                                : ""}
                            </p>
                            {entry.status === "FAILED" && entry.error ? (
                              <p className="mt-1 text-xs text-destructive">
                                {entry.error}
                              </p>
                            ) : null}
                          </div>
                          {entry.status === "READY" && entry.url ? (
                            <Button asChild variant="outline" size="sm">
                              <a href={entry.url}>
                                <Download />
                                Download
                              </a>
                            </Button>
                          ) : (
                            <Badge
                              variant={
                                entry.status === "PENDING" ? "warning" : "danger"
                              }
                            >
                              {entry.status === "PENDING" ? "Pending" : "Failed"}
                            </Badge>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </DialogContent>
              </Dialog>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
