import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PrintSheet } from "@/components/papers/print-sheet";
import { PrintToolbar } from "@/components/papers/print-toolbar";
import {
  canAccessPaper,
  resolvePaperScope,
} from "@/lib/paper-access";
import { getPaperPrintData } from "@/lib/paper-print";
import {
  defaultPrintOptions,
  parsePrintOptions,
  type PaperPrintOptions,
} from "@/lib/pdf/print-options";
import { verifySignedToken, type PrintTokenPayload } from "@/lib/pdf/tokens";
import { PERMISSIONS } from "@/lib/permissions";
import { getTenantContext } from "@/lib/tenant";

export const metadata: Metadata = {
  title: "Print preview",
  robots: { index: false, follow: false },
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function PaperPrintPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const tenant = await getTenantContext();

  const token = verifySignedToken<PrintTokenPayload>(first(query.t));
  const printToken =
    token && token.kind === "print" && token.paperId === id ? token : null;

  if (!printToken && !tenant) {
    redirect(`/login?callbackUrl=/papers/${id}/preview`);
  }

  const paper = await getPaperPrintData(id, {
    versionId: printToken?.versionId ?? null,
  });
  if (!paper) notFound();

  const viewer = tenant
    ? {
        userId: tenant.user.id,
        institutionId: tenant.institution.id,
        isPlatformAdmin: tenant.user.isPlatformAdmin,
      }
    : null;

  let canExport = false;

  if (!printToken) {
    if (!viewer || !tenant) notFound();
    const viewScope = resolvePaperScope(
      viewer,
      tenant.membership?.permissions,
      PERMISSIONS.paperView,
    );
    if (!canAccessPaper(viewer, viewScope, paper.ownership)) notFound();

    const exportScope = resolvePaperScope(
      viewer,
      tenant.membership?.permissions,
      PERMISSIONS.paperExport,
    );
    canExport =
      Boolean(exportScope) &&
      canAccessPaper(viewer, exportScope, paper.ownership);
  }

  const isPdf = first(query.pdf) === "1";
  const fallback: PaperPrintOptions = {
    ...defaultPrintOptions,
    watermark: paper.status !== "FINALIZED",
  };
  const options = printToken
    ? printToken.options
    : parsePrintOptions(query, fallback);

  const pageMargin = isPdf ? "0" : "16mm 14mm 18mm";

  return (
    <>
      <style>{`@page { size: A4; margin: ${pageMargin}; }`}</style>
      {!isPdf && !printToken ? (
        <PrintToolbar
          paperId={paper.id}
          paperTitle={paper.title}
          status={paper.status}
          options={options}
          canExport={canExport}
          version={paper.version}
        />
      ) : null}
      <PrintSheet paper={paper} options={options} />
    </>
  );
}
