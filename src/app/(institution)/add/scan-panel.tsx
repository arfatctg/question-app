"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useT } from "@/i18n/client";
import {
  ScanUploader,
  scanMimeOf,
  type ScanUploaderQuota,
  type ScanUploaderStart,
} from "@/components/scan/scan-uploader";
import type { SectionTypeOption } from "@/lib/group-kinds";
import {
  createInstitutionScanBatch,
  readInstitutionScanPage,
  uploadInstitutionScanPage,
} from "@/lib/tenant-question-actions";

type ScanClass = {
  id: string;
  name: string;
  nameBn: string | null;
  level: number;
};

type Subject = {
  classSubjectId: string;
  /** The class that owns the curriculum this subject comes from. */
  classId: string;
  id: string;
  name: string;
  nameBn: string;
};

export function ScanPanel({
  classes,
  sectionTypes,
  configured,
  quota,
}: {
  classes: ScanClass[];
  sectionTypes: SectionTypeOption[];
  configured: boolean;
  quota: ScanUploaderQuota;
}) {
  const t = useT();
  const scanClasses = React.useMemo(
    () => classes.filter((entry) => entry.level >= 6),
    [classes],
  );

  const [classId, setClassId] = React.useState(scanClasses[0]?.id ?? "");
  const [subjects, setSubjects] = React.useState<Subject[]>([]);
  const [subjectId, setSubjectId] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [captureImages, setCaptureImages] = React.useState(false);

  const selectedSubject =
    subjects.find((entry) => entry.id === subjectId) ?? null;

  React.useEffect(() => {
    if (!classId) return;
    let cancelled = false;
    setLoading(true);
    setSubjects([]);
    setSubjectId("");
    fetch(`/api/taxonomy?classId=${encodeURIComponent(classId)}`)
      .then((response) => {
        if (!response.ok) throw new Error("Failed");
        return response.json() as Promise<{ subjects?: Subject[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data.subjects) ? data.subjects : [];
        setSubjects(list);
        setSubjectId(list[0]?.id ?? "");
      })
      .catch(() => {
        if (!cancelled) toast.error(t("Could not load subjects for that class."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId]);

  const offered = React.useMemo(() => {
    if (!selectedSubject) return [];
    return sectionTypes.filter(
      (type) =>
        type.isActive &&
        type.targets.some(
          (target) =>
            target.classId === selectedSubject.classId &&
            target.subjectId === selectedSubject.id,
        ),
    );
  }, [sectionTypes, selectedSubject]);

  const classSubjectId = selectedSubject?.classSubjectId ?? "";

  const start: ScanUploaderStart = async (files, report, options) => {
    if (!classId || !classSubjectId) {
      return { ok: false, error: t("Choose a class and subject first.") };
    }
    const batch = await createInstitutionScanBatch({
      classId,
      classSubjectId,
      files: files.map((file) => ({
        name: file.name,
        mimeType: scanMimeOf(file),
      })),
      captureImages: options.captureImages,
    });
    if (!batch.ok) return { ok: false, error: batch.error };

    let readCount = 0;
    let failed = 0;
    const uploaded: boolean[] = [];

    // Upload every page before reading any: when a question runs across a page
    // break, reading page N needs page N+1 already on disk as context.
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
      path: `/add/extractions/${batch.jobId}`,
      note:
        failed > 0
          ? t.plural(failed, {
              one: "{count} page could not be read. You can review the rest now and scan it again.",
              other: "{count} pages could not be read. You can review the rest now and scan them again.",
            })
          : undefined,
    };
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{t("Whose paper is this?")}</CardTitle>
          <CardDescription>
            {t(
              "Choose the class and subject so the AI recognises each question's type and layout.",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">{t("Class")}</span>
              <select
                value={classId}
                onChange={(event) => setClassId(event.target.value)}
                className="rounded-xl border border-border bg-surface px-3 py-2"
              >
                {scanClasses.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.nameBn || entry.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">{t("Subject")}</span>
              <select
                value={subjectId}
                disabled={loading || subjects.length === 0}
                onChange={(event) => setSubjectId(event.target.value)}
                className="rounded-xl border border-border bg-surface px-3 py-2"
              >
                {subjects.length === 0 ? (
                  <option value="">
                    {loading ? t("Loading subjects…") : t("No subjects")}
                  </option>
                ) : null}
                {subjects.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.nameBn || entry.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {offered.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {offered.map((type) => (
                <span
                  key={type.id}
                  className="rounded-full border border-border/70 bg-surface px-3 py-1 text-xs"
                >
                  <span className="font-bengali">{type.labelBn}</span>
                  <span className="text-muted-foreground"> · {type.label}</span>
                </span>
              ))}
            </div>
          ) : classSubjectId ? (
            <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
              {t("This subject has no question types set up yet.")}
            </p>
          ) : (
            <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
              {t("Choose a class and subject first.")}
            </p>
          )}
        </CardContent>
      </Card>

      {classSubjectId && offered.length > 0 ? (
        <ScanUploader
          title={t("Scan a question paper")}
          description={t(
            "Add every page of the paper, put them in order, and the AI reads each page in turn. Nothing is saved until you check each question and submit it yourself.",
          )}
          configured={configured}
          quota={quota}
          steps={[
            t("1. Choose the class and subject, then add every page in reading order."),
            t("2. Read the pages — each question is given its type and layout."),
            t("3. Check the wording, layout and type of every question."),
            t(
              "4. Submit — you can send questions to a paper, keep them in your library, or both.",
            ),
          ]}
          countLabel={(count) =>
            t.plural(count, {
              one: "{count} question",
              other: "{count} questions",
            })
          }
          start={start}
          imageCapture={{ checked: captureImages, onChange: setCaptureImages }}
        />
      ) : null}
    </div>
  );
}
