import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PrintSheet } from "@/components/papers/print-sheet";
import { PrintToolbar } from "@/components/papers/print-toolbar";
import type { ShareLinkState } from "@/components/papers/share-link-dialog";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import {
  canAccessPaper,
  resolvePaperScope,
} from "@/lib/paper-access";
import { getPaperPrintData } from "@/lib/paper-print";
import {
  defaultPrintOptions,
  normalizePrintOptions,
  parsePrintOptions,
  printPageCss,
  type PaperPrintOptions,
} from "@/lib/pdf/print-options";
import { verifySignedToken, type PrintTokenPayload } from "@/lib/pdf/tokens";
import { PERMISSIONS } from "@/lib/permissions";
import { resolveBaseUrl } from "@/lib/request-url";
import { getTenantContext, tenantViewer } from "@/lib/tenant";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Print preview"),
    robots: { index: false, follow: false },
  };
}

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

  const viewer = tenant ? tenantViewer(tenant) : null;

  let canExport = false;
  let canShare = false;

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

    const updateScope = resolvePaperScope(
      viewer,
      tenant.membership?.permissions,
      PERMISSIONS.paperUpdate,
    );
    canShare =
      Boolean(updateScope) &&
      canAccessPaper(viewer, updateScope, paper.ownership);
  }

  const isPdf = first(query.pdf) === "1";
  const fallback: PaperPrintOptions = {
    ...defaultPrintOptions,
    watermark: paper.status !== "FINALIZED",
  };
  const options = printToken
    ? printToken.options
    : parsePrintOptions(query, fallback);

  let share: ShareLinkState = null;

  if (canShare && tenant) {
    const record = await db.paper.findFirst({
      where: {
        id: paper.id,
        institutionId: tenant.institution.id,
        deletedAt: null,
      },
      select: { shareToken: true, shareOptions: true },
    });

    if (record?.shareToken) {
      share = {
        url: `${await resolveBaseUrl()}/share/papers/${record.shareToken}`,
        options: normalizePrintOptions(record.shareOptions, fallback),
      };
    }
  }

  return (
    <>
      <style>{printPageCss(options)}</style>
      {!isPdf && !printToken ? (
        <PrintToolbar
          paperId={paper.id}
          paperTitle={paper.title}
          paperType={paper.paperType}
          status={paper.status}
          options={options}
          canExport={canExport}
          canShare={canShare}
          share={share}
          version={paper.version}
        >
          <PrintSheet paper={paper} options={options} />
        </PrintToolbar>
      ) : (
        <PrintSheet paper={paper} options={options} />
      )}
    </>
  );
}
