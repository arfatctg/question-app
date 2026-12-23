"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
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
  Loader2,
  Menu,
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
  ShareLinkDialog,
  type ShareLinkState,
} from "@/components/papers/share-link-dialog";
import sheetStyles from "@/components/papers/print-sheet.module.css";
import { useT } from "@/i18n/client";
import { LOCALE_NAMES } from "@/i18n/locales";
import { PAPER_STATUS_LABEL } from "@/lib/exam-status";
import {
  PRINT_FIT_PAGES_MAX,
  PRINT_FIT_PAGES_MIN,
  PRINT_FONT_SIZE_MAX,
  PRINT_FONT_SIZE_MIN,
  PRINT_OPTION_KEYS,
  PRINT_PAPER_SIZES,
  effectivePrintOrientation,
  printOptionsToQuery,
  type PaperPrintOptions,
} from "@/lib/pdf/print-options";
import { exportPaperPdf } from "@/lib/paper-export-actions";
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
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [zoom, setZoom] = useState(100);
  const [shareOpen, setShareOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [exporting, startExport] = useTransition();
  const [layoutStats, setLayoutStats] = useState<{
    pageCount: number;
    fontSize: number;
  } | null>(null);

  useEffect(() => {
    const onLayout = (event: Event) => {
      const detail = (
        event as CustomEvent<{ pageCount?: number; fontSize?: number }>
      ).detail;
      if (
        typeof detail?.pageCount === "number" &&
        typeof detail?.fontSize === "number"
      ) {
        setLayoutStats({
          pageCount: detail.pageCount,
          fontSize: detail.fontSize,
        });
      }
    };
    window.addEventListener("paper-print-layout", onLayout);
    return () => window.removeEventListener("paper-print-layout", onLayout);
  }, []);

  function updateOptions(next: Partial<PaperPrintOptions>) {
    const params = new URLSearchParams(searchParams.toString());
    const merged: PaperPrintOptions = {
      ...options,
      pagesPerSheet: 1,
      ...next,
    };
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
    });
  }

  const effectiveOrientation = effectivePrintOrientation(options);
  const orientationLocked = options.printType !== "general";
  const sampleOptionKey = PRINT_OPTION_KEYS[options.labels][0];
  const displayedFontSize =
    options.pages > 0 && layoutStats ? layoutStats.fontSize : options.fontSize;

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

        {sidebarOpen ? (
          <div
            className="fixed inset-0 z-40 bg-black/40 lg:hidden print:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        ) : null}

        <aside
          className={cn(
            "shrink-0 flex-col border-border bg-white lg:static lg:flex lg:w-[340px] lg:border-l print:hidden",
            sidebarOpen
              ? "fixed inset-y-0 right-0 z-50 flex w-[min(100vw,340px)] border-l shadow-2xl"
              : "hidden",
          )}
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5 lg:hidden">
            <span className="text-xs font-semibold tracking-wider uppercase">
              {t("Layout")}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("Close")}
              onClick={() => setSidebarOpen(false)}
            >
              <X />
            </Button>
          </div>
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

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t("Fit to pages")}
                  </p>
                  {layoutStats ? (
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {options.pages > 0
                        ? t("{pages}p · {size}pt", {
                            pages: layoutStats.pageCount,
                            size: layoutStats.fontSize,
                          })
                        : t.plural(layoutStats.pageCount, {
                            one: "{count} page",
                            other: "{count} pages",
                          })}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={options.pages === 0}
                    onClick={() => updateOptions({ pages: 0 })}
                    className={cn(
                      "flex h-9 flex-1 items-center justify-center rounded-xl border px-3 text-xs font-medium transition-colors",
                      options.pages === 0
                        ? "border-brand/40 bg-brand/5 text-brand shadow-xs"
                        : "border-border bg-surface/60 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t("Auto")}
                  </button>
                  <div
                    className={cn(
                      "flex items-center gap-1 rounded-xl border p-0.5 transition-colors",
                      options.pages > 0
                        ? "border-brand/40 bg-white shadow-xs"
                        : "border-transparent bg-surface",
                    )}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("Decrease fit pages")}
                      disabled={options.pages <= PRINT_FIT_PAGES_MIN}
                      onClick={() =>
                        updateOptions({
                          pages: Math.max(PRINT_FIT_PAGES_MIN, options.pages - 1),
                        })
                      }
                    >
                      <Minus className="size-3.5" />
                    </Button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={PRINT_FIT_PAGES_MIN}
                      max={PRINT_FIT_PAGES_MAX}
                      aria-label={t("Fit to pages")}
                      placeholder="—"
                      value={options.pages > 0 ? options.pages : ""}
                      onChange={(event) => {
                        const raw = event.target.value.trim();
                        if (raw === "") {
                          updateOptions({ pages: 0 });
                          return;
                        }
                        const parsed = Number.parseInt(raw, 10);
                        if (Number.isFinite(parsed) && parsed >= 1) {
                          updateOptions({
                            pages: Math.min(PRINT_FIT_PAGES_MAX, parsed),
                          });
                        }
                      }}
                      className="h-7 w-10 bg-transparent text-center text-xs font-semibold tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("Increase fit pages")}
                      disabled={options.pages >= PRINT_FIT_PAGES_MAX}
                      onClick={() =>
                        updateOptions({
                          pages:
                            options.pages === 0
                              ? PRINT_FIT_PAGES_MIN
                              : Math.min(PRINT_FIT_PAGES_MAX, options.pages + 1),
                        })
                      }
                    >
                      <Plus className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </div>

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
                    disabled={Math.round(displayedFontSize) <= PRINT_FONT_SIZE_MIN}
                    onClick={() =>
                      updateOptions({
                        pages: 0,
                        fontSize: Math.max(
                          PRINT_FONT_SIZE_MIN,
                          Math.floor(displayedFontSize) === displayedFontSize
                            ? displayedFontSize - 1
                            : Math.floor(displayedFontSize),
                        ),
                      })
                    }
                  >
                    <Minus className="size-3.5" />
                  </Button>
                  <span className="min-w-[44px] text-center text-xs font-semibold tabular-nums">
                    {displayedFontSize}pt
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("Increase font size")}
                    disabled={Math.round(displayedFontSize) >= PRINT_FONT_SIZE_MAX}
                    onClick={() =>
                      updateOptions({
                        pages: 0,
                        fontSize: Math.min(
                          PRINT_FONT_SIZE_MAX,
                          Math.ceil(displayedFontSize) === displayedFontSize
                            ? displayedFontSize + 1
                            : Math.ceil(displayedFontSize),
                        ),
                      })
                    }
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>

              <SegmentedField
                label={t("Option style")}
                value={options.optionStyle}
                options={[
                  {
                    value: "circle",
                    label: t("Circle"),
                    icon: (
                      <span className="inline-grid size-4 shrink-0 place-items-center rounded-full border border-current text-[9px] font-semibold leading-none">
                        {sampleOptionKey}
                      </span>
                    ),
                  },
                  { value: "parens", label: `(${sampleOptionKey})` },
                  { value: "paren", label: `${sampleOptionKey})` },
                ]}
                onChange={(value) =>
                  updateOptions({
                    optionStyle: value as PaperPrintOptions["optionStyle"],
                  })
                }
              />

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
                  <span>{t("Show logo")}</span>
                  <Checkbox
                    checked={options.showLogo}
                    onCheckedChange={(checked) =>
                      updateOptions({ showLogo: checked === true })
                    }
                    aria-label={t("Show logo")}
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border/70 bg-surface/50 px-3 py-2 text-xs font-medium">
                  <span>{t("Name & Roll box")}</span>
                  <Checkbox
                    checked={options.showStudentBox}
                    onCheckedChange={(checked) =>
                      updateOptions({ showStudentBox: checked === true })
                    }
                    aria-label={t("Student name and roll box")}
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

        <Button
          type="button"
          variant="brand"
          size="icon"
          aria-label={t("Layout")}
          onClick={() => setSidebarOpen(true)}
          className="fixed right-4 bottom-4 z-30 size-12 rounded-full shadow-lg lg:hidden print:hidden"
        >
          <Menu className="size-5" />
        </Button>
      </div>
    </div>
  );
}
