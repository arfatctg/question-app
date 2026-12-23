"use client";

import * as React from "react";
import { ArrowLeft, Loader2, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { ExtractionReviewForm } from "@/components/questions/extraction-review-form";
import { PrimaryScanReview } from "@/components/primary/primary-scan-review";
import {
  ScanUploader,
  scanMimeOf,
  type ScanUploaderQuota,
  type ScanUploaderStart,
} from "@/components/scan/scan-uploader";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/client";
import type { ExtractedQuestion, ExtractionTypeHint } from "@/lib/ai/extract";
import type {
  PrimaryScanKind,
  PrimaryScanSectionDraft,
} from "@/lib/ai/primary-scan";
import type { PaperBuilderItem } from "@/lib/paper-types";
import {
  addPrimaryScanSectionsToCurrentPaper,
  createPrimaryScanBatch,
  loadPrimaryScanForBuilder,
  readPrimaryScanPage,
  uploadPrimaryScanPage,
} from "@/lib/primary-scan-actions";
import {
  addScanQuestionsToCurrentPaper,
  commitInstitutionExtraction,
  createInstitutionScanBatch,
  loadInstitutionExtractionForBuilder,
  readInstitutionScanPage,
  setInstitutionExtractionAnswer,
  setInstitutionExtractionQuestion,
  uploadInstitutionReviewImage,
  uploadInstitutionScanPage,
} from "@/lib/tenant-question-actions";

type ReviewData = {
  jobId: string;
  fileName: string;
  questions: ExtractedQuestion[];
  types: ExtractionTypeHint[];
  typeLabels: Record<string, string>;
};

type PrimaryReviewData = {
  jobId: string;
  sections: PrimaryScanSectionDraft[];
  allowedKinds: PrimaryScanKind[];
  chapters: { id: string; title: string; titleBn: string | null }[];
  committedSections: string[];
};

export function ScanToPaperDialog({
  open,
  onOpenChange,
  paperId,
  paperTitle,
  classId,
  className,
  classNameBn,
  subjectName,
  classSubjectId,
  configured,
  quota,
  isPrimaryPaper = false,
  onFlush,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paperId: string;
  paperTitle: string;
  classId: string;
  className: string;
  classNameBn: string | null;
  subjectName: string;
  classSubjectId: string;
  configured: boolean;
  quota: ScanUploaderQuota;
  isPrimaryPaper?: boolean;
  onFlush: () => Promise<boolean>;
  onAdded: (items: PaperBuilderItem[], added: number) => void;
}) {
  const t = useT();
  const [loadingReview, setLoadingReview] = React.useState(false);
  const [review, setReview] = React.useState<ReviewData | null>(null);
  const [primaryReview, setPrimaryReview] =
    React.useState<PrimaryReviewData | null>(null);

  React.useEffect(() => {
    if (!open) {
      setReview(null);
      setPrimaryReview(null);
      setLoadingReview(false);
    }
  }, [open]);

  const start: ScanUploaderStart = async (files, report, options) => {
    if (!classId || !classSubjectId) {
      return { ok: false, error: t("Choose a class and subject first.") };
    }
    if (isPrimaryPaper) {
      const batch = await createPrimaryScanBatch({
        classId,
        classSubjectId,
        files: files.map((file) => ({
          name: file.name,
          mimeType: scanMimeOf(file),
        })),
      });
      if (!batch.ok) return { ok: false, error: batch.error };

      let readCount = 0;
      let failed = 0;
      const uploaded: boolean[] = [];

      for (let index = 0; index < files.length; index += 1) {
        report.uploading(index);
        const form = new FormData();
        form.append("file", files[index]);
        const result = await uploadPrimaryScanPage(batch.jobId, index, form);
        uploaded[index] = result.ok;
        if (!result.ok) {
          failed += 1;
          report.failed(index, result.error);
        }
      }

      for (let index = 0; index < files.length; index += 1) {
        if (!uploaded[index]) continue;

        report.reading(index);
        const read = await readPrimaryScanPage(batch.jobId, index);
        if (!read.ok) {
          failed += 1;
          report.failed(index, read.error);
          continue;
        }

        readCount += 1;
        report.done(index, read.items);
      }

      if (readCount === 0) {
        return {
          ok: false,
          error: t(
            "No page could be read. Check the images and try again — failed pages are not charged.",
          ),
        };
      }

      return {
        ok: true,
        path: batch.jobId,
        note:
          failed > 0
            ? t.plural(failed, {
                one: "{count} page could not be read. You can review the rest now and scan it again.",
                other: "{count} pages could not be read. You can review the rest now and scan them again.",
              })
            : undefined,
      };
    }

    const batch = await createInstitutionScanBatch({
      classId,
      classSubjectId,
      files: files.map((file, index) => ({
        name: file.name,
        mimeType: scanMimeOf(file),
        captureImages: options.pageCaptureImages[index] === true,
      })),
    });
    if (!batch.ok) return { ok: false, error: batch.error };

    let readCount = 0;
    let failed = 0;
    const uploaded: boolean[] = [];

    for (let index = 0; index < files.length; index += 1) {
      report.uploading(index);
      const form = new FormData();
      form.append("file", files[index]);
      const result = await uploadInstitutionScanPage(batch.jobId, index, form);
      uploaded[index] = result.ok;
      if (!result.ok) {
        failed += 1;
        report.failed(index, result.error);
      }
    }

    for (let index = 0; index < files.length; index += 1) {
      if (!uploaded[index]) continue;

      report.reading(index);
      const read = await readInstitutionScanPage(batch.jobId, index);
      if (!read.ok) {
        failed += 1;
        report.failed(index, read.error);
        continue;
      }

      readCount += 1;
      report.done(index, read.questions);
    }

    if (readCount === 0) {
      return {
        ok: false,
        error: t(
          "No page could be read. Check the images and try again — failed pages are not charged.",
        ),
      };
    }

    return {
      ok: true,
      path: batch.jobId,
      note:
        failed > 0
          ? t.plural(failed, {
              one: "{count} page could not be read. You can review the rest now and scan it again.",
              other: "{count} pages could not be read. You can review the rest now and scan them again.",
            })
          : undefined,
    };
  };

  async function openReview(jobId: string) {
    setLoadingReview(true);
    try {
      if (isPrimaryPaper) {
        const result = await loadPrimaryScanForBuilder(jobId);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        setPrimaryReview({
          jobId: result.jobId,
          sections: result.sections,
          allowedKinds: result.allowedKinds,
          chapters: result.chapters,
          committedSections: result.committedSections,
        });
        return;
      }
      const result = await loadInstitutionExtractionForBuilder(jobId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setReview({
        jobId: result.jobId,
        fileName: result.fileName,
        questions: result.questions,
        types: result.types,
        typeLabels: result.typeLabels,
      });
    } catch {
      toast.error(t("Could not load scanned questions."));
    } finally {
      setLoadingReview(false);
    }
  }

  const inReview = Boolean(review || primaryReview);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-5xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
        <div className="shrink-0 border-b border-border/80 bg-white px-6 py-4">
          <DialogHeader className="gap-1.5 text-left">
            <div className="flex items-center gap-2.5">
              {inReview ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setReview(null);
                    setPrimaryReview(null);
                  }}
                >
                  <ArrowLeft className="size-4" />
                  {t("Back")}
                </Button>
              ) : (
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                  <ScanLine className="size-4.5" />
                </span>
              )}
              <div className="min-w-0">
                <DialogTitle className="truncate text-base font-semibold">
                  {inReview ? t("Review scanned questions") : t("Scan a paper")}
                </DialogTitle>
                <DialogDescription className="truncate text-xs">
                  {classNameBn && classNameBn !== className
                    ? `${classNameBn} · ${className}`
                    : className}{" "}
                  · {subjectName} · {paperTitle}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        {loadingReview ? (
          <div className="flex flex-1 items-center justify-center gap-2 px-6 py-16 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-brand" />
            {t("Loading…")}
          </div>
        ) : primaryReview ? (
          <div className="flex-1 overflow-y-auto px-6 py-5">
            <PrimaryScanReview
              jobId={primaryReview.jobId}
              sections={primaryReview.sections}
              allowedKinds={primaryReview.allowedKinds}
              chapters={primaryReview.chapters}
              committedSections={primaryReview.committedSections}
              alreadyCommitted={false}
              directPaper={{
                paperId,
                paperTitle,
                onAddToPaper: async (input) => {
                  const flushed = await onFlush();
                  if (!flushed) {
                    return {
                      ok: false,
                      error: t("Your latest changes could not be saved. Try again."),
                    };
                  }
                  const res = await addPrimaryScanSectionsToCurrentPaper({
                    paperId,
                    jobId: primaryReview.jobId,
                    sections: input.sections,
                    saveToBank: input.saveToBank,
                  });
                  if (!res.ok) return res;
                  onAdded(res.items, res.added);
                  onOpenChange(false);
                  return { ok: true, added: res.added };
                },
              }}
            />
          </div>
        ) : review ? (
          <div className="flex-1 overflow-y-auto px-6 py-5">
            <ExtractionReviewForm
              jobId={review.jobId}
              questions={review.questions}
              classes={[{ id: classId, name: className, nameBn: classNameBn ?? className }]}
              alreadyCommitted={false}
              commit={commitInstitutionExtraction}
              setAnswer={setInstitutionExtractionAnswer}
              updateQuestion={setInstitutionExtractionQuestion}
              taxonomyUrl="/api/taxonomy"
              initialTaxonomy={{ classId, classSubjectId }}
              uploadImage={uploadInstitutionReviewImage}
              typeLabels={review.typeLabels}
              types={review.types}
              directPaper={{
                paperId,
                paperTitle,
                onAddToPaper: async (input) => {
                  const flushed = await onFlush();
                  if (!flushed) {
                    return {
                      ok: false,
                      error: t("Your latest changes could not be saved. Try again."),
                    };
                  }
                  const res = await addScanQuestionsToCurrentPaper({
                    paperId,
                    jobId: review.jobId,
                    classId: input.classId,
                    classSubjectId: input.classSubjectId,
                    questionIds: input.questionIds,
                    placements: input.placements,
                    addToLibrary: input.addToLibrary,
                  });
                  if (!res.ok) return res;
                  onAdded(res.items, res.added);
                  onOpenChange(false);
                  return { ok: true, added: res.added };
                },
              }}
            />
          </div>
        ) : (
          <ScanUploader
            title={t("Scan a question paper")}
            description={t(
              "Add every page of the paper, put them in order, and the AI reads each page in turn. Nothing is saved until you check each question and submit it yourself.",
            )}
            configured={configured}
            quota={quota}
            steps={[
              t("1. Add every page of the paper in reading order."),
              t("2. Read the pages — each question is given its type and layout."),
              t("3. Check the wording, layout and type of every question."),
              t("4. Add the checked questions to this paper (and optionally My Library)."),
            ]}
            countLabel={(count) =>
              t.plural(count, {
                one: "{count} question",
                other: "{count} questions",
              })
            }
            start={start}
            allowImageCapture={!isPrimaryPaper}
            stickyFooter
            onCancel={() => onOpenChange(false)}
            onComplete={(result) => {
              if (result.note) toast.info(result.note);
              void openReview(result.path);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
