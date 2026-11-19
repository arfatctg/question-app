import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PrintSheet } from "@/components/papers/print-sheet";
import { SharePrintBar } from "@/components/papers/share-print-bar";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import {
  defaultPrintOptions,
  normalizePrintOptions,
  printPageCss,
} from "@/lib/pdf/print-options";
import { getPaperPrintData } from "@/lib/paper-print";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Question paper"),
    robots: { index: false, follow: false },
  };
}

export default async function SharedPaperPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const record = await db.paper.findFirst({
    where: { shareToken: token, deletedAt: null },
    select: { id: true, shareOptions: true },
  });
  if (!record) notFound();

  const paper = await getPaperPrintData(record.id, { versionId: null });
  if (!paper) notFound();

  const options = normalizePrintOptions(record.shareOptions, {
    ...defaultPrintOptions,
    watermark: paper.status !== "FINALIZED",
  });

  return (
    <>
      <style>{printPageCss(options)}</style>
      <SharePrintBar token={token} title={paper.title} options={options} />
      <PrintSheet paper={paper} options={options} />
    </>
  );
}
