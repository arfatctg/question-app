"use client";

import * as React from "react";
import { useT } from "@/i18n/client";
import {
  ScanUploader,
  scanMimeOf,
  type ScanUploaderQuota,
  type ScanUploaderStart,
} from "@/components/scan/scan-uploader";
import {
  createInstitutionScanBatch,
  readInstitutionScanPage,
  uploadInstitutionScanPage,
} from "@/lib/tenant-question-actions";

export function ScanPanel({
  configured,
  quota,
}: {
  configured: boolean;
  quota: ScanUploaderQuota;
}) {
  const t = useT();
  const [captureImages, setCaptureImages] = React.useState(false);

  const start: ScanUploaderStart = async (files, report, options) => {
    const batch = await createInstitutionScanBatch({
      files: files.map((file) => ({
        name: file.name,
        mimeType: scanMimeOf(file),
      })),
      captureImages: options.captureImages,
    });
    if (!batch.ok) return { ok: false, error: batch.error };

    let readCount = 0;
    let failed = 0;

    for (let index = 0; index < files.length; index += 1) {
      report.uploading(index);
      const form = new FormData();
      form.append("file", files[index]);
      const uploaded = await uploadInstitutionScanPage(batch.jobId, index, form);
      if (!uploaded.ok) {
        failed += 1;
        report.failed(index, uploaded.error);
        continue;
      }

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
    <ScanUploader
      title={t("Scan a question paper")}
      description={t(
        "Add every page of the paper, put them in order, and the AI reads each page in turn. Nothing is saved until you check each question and submit it yourself.",
      )}
      configured={configured}
      quota={quota}
      steps={[
        t("1. Add every page and drag them into reading order."),
        t("2. Read the pages — each one is checked against its image."),
        t("3. Tick the questions that are correct and place them."),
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
  );
}
