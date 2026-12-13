"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useState,
  useTransition,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  BookOpen,
  Columns2,
  Download,
  FileText,
  History,
  Loader2,
  Minus,
  Plus,
  Printer,
  RectangleHorizontal,
  RectangleVertical,
  RotateCcw,
  Share2,
  X,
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
  ShareLinkDialog,
  type ShareLinkState,
} from "@/components/papers/share-link-dialog";
import sheetStyles from "@/components/papers/print-sheet.module.css";
import { useLocale, useT } from "@/i18n/client";
import { formatDateTime } from "@/i18n/format";
import { LOCALE_NAMES } from "@/i18n/locales";
import { PAPER_STATUS_LABEL } from "@/lib/exam-status";
import {
  PRINT_FONT_SIZE_MAX,
  PRINT_FONT_SIZE_MIN,
  PRINT_PAPER_SIZES,
  effectivePrintOrientation,
  printOptionsToQuery,
  type PaperPrintOptions,
} from "@/lib/pdf/print-options";
import {
  exportPaperPdf,
  listPaperExports,
  type PaperExportEntry,
} from "@/lib/paper-export-actions";
import { cn } from "@/lib/utils";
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

const ZOOM_MIN = 50;
const ZOOM_MAX = 150;
const ZOOM_STEP = 10;

function formatSize(bytes: number | null) {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function SegmentedField<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn(
          "grid gap-1 rounded-xl bg-surface p-1",
          disabled && "opacity-60",
        )}
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onChange(option.value)}
              className={cn(
                "flex h-8 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors",
                active
                  ? "border border-brand/40 bg-white text-brand shadow-xs"
                  : "border border-transparent text-muted-foreground hover:text-foreground",
                disabled && "cursor-not-allowed",
              )}
            >
              {option.icon}
              <span className="truncate">{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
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
  children,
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
  children?: ReactNode;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [zoom, setZoom] = useState(100);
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
      toast.success(t("PDF generated"), { description: result.fileName });
      const link = document.createElement("a");
      link.href = result.url;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();

      if (exportsOpen) void loadExports();
    });
  }

  const effectiveOrientation = effectivePrintOrientation(options);
  const orientationLocked =
    options.printType !== "general" || options.pagesPerSheet === 2;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-surface print:h-auto print:overflow-visible print:bg-white">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-white px-4 py-2.5 print:hidden">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand">
            <Printer className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-semibold">{paperTitle}</p>
              <Badge variant={STATUS_VARIANT[status]}>
                {t.text(PAPER_STATUS_LABEL[status])}
              </Badge>
              {version ? <Badge variant="outline">v{version}</Badge> : null}
            </div>
            <p className="text-xs text-muted-foreground">
              {t("Print preview")} · {options.paperSize}{" "}
              {t(effectiveOrientation === "landscape" ? "landscape" : "portrait")}
              {status === "FINALIZED" ? ` · ${t("finalised version")}` : ""}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {canShare ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShareOpen(true)}
              >
                <Share2 />
                <span className="hidden sm:inline">{t("Share")}</span>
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

          {canExport ? (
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
                  <span className="hidden sm:inline">{t("Exports")}</span>
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                  <DialogTitle>{t("Export history")}</DialogTitle>
                  <DialogDescription>
                    {t(
                      "Generated PDFs for this paper. Download links expire after 10 minutes.",
                    )}
                  </DialogDescription>
                </DialogHeader>

                {exportsLoading ? (
                  <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                    {t("Loading exports…")}
                  </p>
                ) : exportsError ? (
                  <p className="py-6 text-sm text-destructive">{exportsError}</p>
                ) : exportList.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    {t("No PDFs have been exported yet.")}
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
                            {entry.fileName ?? t("Question paper.pdf")}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDateTime(locale, entry.createdAt)}
                            {entry.version ? ` · v${entry.version}` : ""}
                            {` · ${formatSize(entry.sizeBytes)}`}
                            {entry.requestedByName
                              ? ` · ${entry.requestedByName}`
                              : ""}
                          </p>
                          {entry.status === "FAILED" && entry.error ? (
                            <p className="mt-1 text-xs text-destructive">
                              {t.text(entry.error)}
                            </p>
                          ) : null}
                        </div>
                        {entry.status === "READY" && entry.url ? (
                          <Button asChild variant="outline" size="sm">
                            <a href={entry.url}>
                              <Download />
                              {t("Download")}
                            </a>
                          </Button>
                        ) : (
                          <Badge
                            variant={
                              entry.status === "PENDING" ? "warning" : "danger"
                            }
                          >
                            {entry.status === "PENDING"
                              ? t("Pending")
                              : t("Failed")}
                          </Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </DialogContent>
            </Dialog>
          ) : null}

          <Button
            asChild
            variant="ghost"
            size="icon-sm"
            aria-label={t("Back to builder")}
          >
            <Link href={`/papers/${paperId}/edit`}>
              <X />
            </Link>
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row print:block">
        <div className="relative flex min-h-0 flex-1 flex-col bg-[#e4e6ea] print:block print:bg-white">
          <div className="pointer-events-none sticky top-3 z-20 flex justify-center pt-3 print:hidden">
            <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-border/80 bg-white/95 px-1.5 py-1 shadow-sm backdrop-blur">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("Zoom out")}
                disabled={zoom <= ZOOM_MIN}
                onClick={() => setZoom((prev) => Math.max(ZOOM_MIN, prev - ZOOM_STEP))}
              >
                <Minus className="size-3.5" />
              </Button>
              <span className="min-w-[46px] text-center text-xs font-semibold tabular-nums">
                {zoom}%
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("Zoom in")}
                disabled={zoom >= ZOOM_MAX}
                onClick={() => setZoom((prev) => Math.min(ZOOM_MAX, prev + ZOOM_STEP))}
              >
                <Plus className="size-3.5" />
              </Button>
              <span className="mx-0.5 h-4 w-px bg-border" aria-hidden />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("Reset zoom")}
                disabled={zoom === 100}
                onClick={() => setZoom(100)}
              >
                <RotateCcw className="size-3.5" />
              </Button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto print:overflow-visible">
            <div
              className={sheetStyles.previewZoomHost}
              style={{ "--preview-zoom": zoom / 100 } as CSSProperties}
            >
              {children}
            </div>
          </div>
        </div>

        <aside className="flex w-full shrink-0 flex-col border-t border-border bg-white lg:w-[340px] lg:border-l lg:border-t-0 print:hidden">
          <div className="flex-1 space-y-5 overflow-y-auto p-4">
            <section className="space-y-3">
              <h2 className="text-xs font-semibold tracking-wider text-foreground uppercase">
                {t("Layout")}
              </h2>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("Print type")}
                </p>
                <div
                  role="radiogroup"
                  aria-label={t("Print type")}
                  className="grid grid-cols-3 gap-1.5"
                >
                  {(
                    [
                      { value: "general", label: t("General"), icon: FileText },
                      { value: "booklet", label: t("Booklet"), icon: BookOpen },
                      { value: "divided", label: t("Divided"), icon: Columns2 },
                    ] as const
                  ).map(({ value, label, icon: Icon }) => {
                    const active = options.printType === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => updateOptions({ printType: value })}
                        className={cn(
                          "flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-medium transition-colors",
                          active
                            ? "border-brand bg-brand/5 text-brand"
                            : "border-border bg-white text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Icon className="size-4" />
                        <span className="truncate">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <SegmentedField
                label={t("Pages per sheet")}
                value={
                  options.printType === "general"
                    ? String(options.pagesPerSheet)
                    : "2"
                }
                disabled={options.printType !== "general"}
                options={[
                  { value: "1", label: "1" },
                  { value: "2", label: "2" },
                  { value: "4", label: "4" },
                ]}
                onChange={(value) =>
                  updateOptions({
                    pagesPerSheet: Number(
                      value,
                    ) as PaperPrintOptions["pagesPerSheet"],
                  })
                }
              />

              <SegmentedField
                label={t("Columns")}
                value={String(options.columns)}
                options={[
                  { value: "1", label: "1" },
                  { value: "2", label: "2" },
                  { value: "3", label: "3" },
                ]}
                onChange={(value) =>
                  updateOptions({
                    columns: Number(value) as PaperPrintOptions["columns"],
                  })
                }
              />

              <SegmentedField
                label={t("Paper size")}
                value={options.paperSize}
                options={PRINT_PAPER_SIZES.map((size) => ({
                  value: size,
                  label: size,
                }))}
                onChange={(value) =>
                  updateOptions({
                    paperSize: value as PaperPrintOptions["paperSize"],
                  })
                }
              />

              <SegmentedField
                label={t("Orientation")}
                value={effectiveOrientation}
                disabled={orientationLocked}
                options={[
                  {
                    value: "portrait",
                    label: t("Portrait"),
                    icon: <RectangleVertical className="size-3.5" />,
                  },
                  {
                    value: "landscape",
                    label: t("Landscape"),
                    icon: <RectangleHorizontal className="size-3.5" />,
                  },
                ]}
                onChange={(value) =>
                  updateOptions({
                    orientation: value as PaperPrintOptions["orientation"],
                  })
                }
              />

              <SegmentedField
                label={t("Margin")}
                value={options.margin}
                options={[
                  { value: "narrow", label: t("Narrow") },
                  { value: "normal", label: t("Normal") },
                  { value: "wide", label: t("Wide") },
                ]}
                onChange={(value) =>
                  updateOptions({
                    margin: value as PaperPrintOptions["margin"],
                  })
                }
              />
            </section>

            <div className="h-px bg-border" />

            <section className="space-y-3">
              <h2 className="text-xs font-semibold tracking-wider text-foreground uppercase">
                {t("Content")}
              </h2>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {t("Font size")}
                </span>
                <div className="flex items-center gap-1 rounded-xl bg-surface p-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("Decrease font size")}
                    disabled={options.fontSize <= PRINT_FONT_SIZE_MIN}
                    onClick={() =>
                      updateOptions({
                        fontSize: Math.max(
                          PRINT_FONT_SIZE_MIN,
                          options.fontSize - 1,
                        ),
                      })
                    }
                  >
                    <Minus className="size-3.5" />
                  </Button>
                  <span className="min-w-[40px] text-center text-xs font-semibold tabular-nums">
                    {options.fontSize}pt
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("Increase font size")}
                    disabled={options.fontSize >= PRINT_FONT_SIZE_MAX}
                    onClick={() =>
                      updateOptions({
                        fontSize: Math.min(
                          PRINT_FONT_SIZE_MAX,
                          options.fontSize + 1,
                        ),
                      })
                    }
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>

              <SegmentedField
                label={t("Answers")}
                value={options.answers}
                options={[
                  { value: "none", label: t("None") },
                  { value: "inline", label: t("Inline") },
                  { value: "separate", label: t("Separate") },
                ]}
                onChange={(value) =>
                  updateOptions({
                    answers: value as PaperPrintOptions["answers"],
                  })
                }
              />

              <SegmentedField
                label={t("Labels")}
                value={options.labels}
                options={[
                  { value: "en", label: LOCALE_NAMES.en },
                  { value: "bn", label: LOCALE_NAMES.bn },
                ]}
                onChange={(value) =>
                  updateOptions({
                    labels: value as PaperPrintOptions["labels"],
                  })
                }
              />

              <SegmentedField
                label={t("Numerals")}
                value={options.numerals}
                options={[
                  { value: "en", label: "1 2 3" },
                  { value: "bn", label: "০ ১ ২" },
                ]}
                onChange={(value) =>
                  updateOptions({
                    numerals: value as PaperPrintOptions["numerals"],
                  })
                }
              />

              <div className="space-y-2 pt-1">
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border/70 bg-surface/50 px-3 py-2 text-xs font-medium">
                  <span>{t("Watermark")}</span>
                  <Checkbox
                    checked={options.watermark}
                    onCheckedChange={(checked) =>
                      updateOptions({ watermark: checked === true })
                    }
                    aria-label={t("Draft watermark")}
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border/70 bg-surface/50 px-3 py-2 text-xs font-medium">
                  <span>{t("Bold question titles")}</span>
                  <Checkbox
                    checked={options.boldQuestionTitles}
                    onCheckedChange={(checked) =>
                      updateOptions({ boldQuestionTitles: checked === true })
                    }
                    aria-label={t("Bold question titles")}
                  />
                </label>

                {paperType === "MCQ" ? (
                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border/70 bg-surface/50 px-3 py-2 text-xs font-medium">
                    <span>{t("Answer sheet")}</span>
                    <Checkbox
                      checked={options.answerSheet}
                      onCheckedChange={(checked) =>
                        updateOptions({ answerSheet: checked === true })
                      }
                      aria-label={t("Student name and roll number row")}
                    />
                  </label>
                ) : null}

                {options.printType === "divided" ? (
                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border/70 bg-surface/50 px-3 py-2 text-xs font-medium">
                    <span>{t("Cutting guide")}</span>
                    <Checkbox
                      checked={options.cuttingGuide}
                      onCheckedChange={(checked) =>
                        updateOptions({ cuttingGuide: checked === true })
                      }
                      aria-label={t("Cutting guide")}
                    />
                  </label>
                ) : null}
              </div>
            </section>
          </div>

          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-white p-4">
            <Button asChild variant="outline" size="sm">
              <Link href={`/papers/${paperId}/edit`}>{t("Back")}</Link>
            </Button>

            {canExport ? (
              <Button
                variant="outline"
                size="sm"
                onClick={handleExport}
                disabled={exporting}
              >
                {exporting ? <Loader2 className="animate-spin" /> : <Download />}
                {exporting ? t("Generating…") : t("Export PDF")}
              </Button>
            ) : null}

            <Button variant="brand" size="sm" onClick={() => window.print()}>
              <Printer />
              {t("Print")}
            </Button>
          </footer>
        </aside>
      </div>
    </div>
  );
}
