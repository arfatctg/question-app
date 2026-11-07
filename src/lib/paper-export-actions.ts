"use server";

import { headers } from "next/headers";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { canAccessPaper, resolvePaperScope } from "@/lib/paper-access";
import { getPaperPrintData } from "@/lib/paper-print";
import {
  defaultPrintOptions,
  normalizePrintOptions,
  printOptionsToQuery,
} from "@/lib/pdf/print-options";
import { renderPaperPdf } from "@/lib/pdf/render";
import { exportStorageKey, writeExportFile } from "@/lib/pdf/storage";
import { createSignedToken } from "@/lib/pdf/tokens";
import { PERMISSIONS } from "@/lib/permissions";
import { getTenantContext } from "@/lib/tenant";
import { logger } from "@/lib/logger";

const DOWNLOAD_TTL_SECONDS = 10 * 60;
const PRINT_TOKEN_TTL_SECONDS = 3 * 60;
const DUPLICATE_WINDOW_MS = 30_000;

export type ExportPaperResult =
  | { ok: true; exportId: string; fileName: string; url: string }
  | { ok: false; error: string };

export type PaperExportEntry = {
  id: string;
  fileName: string | null;
  version: number | null;
  status: "PENDING" | "READY" | "FAILED";
  sizeBytes: number | null;
  error: string | null;
  createdAt: string;
  requestedByName: string | null;
  url: string | null;
};

export type ListPaperExportsResult =
  | { ok: true; exports: PaperExportEntry[] }
  | { ok: false; error: string };

function safeFileName(title: string, version: number | null) {
  const slug = title
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  const suffix = version ? `-v${version}` : "";
  return `${slug || "question-paper"}${suffix}.pdf`;
}

function downloadPath(exportId: string) {
  const token = createSignedToken(
    { kind: "download", exportId },
    DOWNLOAD_TTL_SECONDS,
  );
  return `/api/papers/exports/${exportId}/download?t=${encodeURIComponent(token)}`;
}

async function resolveBaseUrl() {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  if (!host) return env().APP_URL.replace(/\/$/, "");
  const proto =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1")
      ? "http"
      : "https");
  return `${proto}://${host}`;
}

export async function exportPaperPdf(input: {
  paperId: string;
  options?: unknown;
}): Promise<ExportPaperResult> {
  const tenant = await getTenantContext();
  if (!tenant) {
    return { ok: false, error: "Your session expired. Sign in again." };
  }

  const viewer = {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };
  const exportScope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperExport,
  );
  if (!exportScope) {
    return { ok: false, error: "You do not have permission to export papers." };
  }

  const paper = await db.paper.findFirst({
    where: {
      id: input.paperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      id: true,
      institutionId: true,
      createdById: true,
      title: true,
      status: true,
      exam: { select: { assigneeId: true, createdById: true } },
    },
  });
  if (!paper || !canAccessPaper(viewer, exportScope, paper)) {
    return { ok: false, error: "This paper is unavailable." };
  }

  const options = normalizePrintOptions(input.options, defaultPrintOptions);

  const pending = await db.paperExport.findFirst({
    where: {
      paperId: paper.id,
      status: "PENDING",
      createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
    },
    select: { id: true },
  });
  if (pending) {
    return {
      ok: false,
      error: "A PDF is already being generated. Try again in a moment.",
    };
  }

  const record = await db.paperExport.create({
    data: {
      institutionId: tenant.institution.id,
      paperId: paper.id,
      status: "PENDING",
      options: options as object,
      requestedById: tenant.user.id,
    },
    select: { id: true },
  });

  try {
    const printData = await getPaperPrintData(paper.id);
    if (!printData) throw new Error("Paper could not be loaded.");

    const fileName = safeFileName(paper.title, printData.version);
    const storageKey = exportStorageKey(tenant.institution.id, record.id);

    const printToken = createSignedToken(
      {
        kind: "print",
        paperId: paper.id,
        versionId: printData.versionId,
        options,
      },
      PRINT_TOKEN_TTL_SECONDS,
    );
    const url = `${await resolveBaseUrl()}/papers/${paper.id}/preview?pdf=1&t=${encodeURIComponent(printToken)}&${printOptionsToQuery(options)}`;

    const pdf = await renderPaperPdf(url);
    await writeExportFile(storageKey, pdf);

    await db.paperExport.update({
      where: { id: record.id },
      data: {
        status: "READY",
        version: printData.version,
        fileName,
        storageKey,
        sizeBytes: pdf.byteLength,
        completedAt: new Date(),
      },
    });

    await recordAudit({
      action: "paper.exported",
      entityType: "Paper",
      entityId: paper.id,
      institutionId: tenant.institution.id,
      actorId: tenant.user.id,
      metadata: {
        exportId: record.id,
        version: printData.version,
        options,
        sizeBytes: pdf.byteLength,
      },
    });

    return {
      ok: true,
      exportId: record.id,
      fileName,
      url: downloadPath(record.id),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("paper.export_failed", error, {
      paperId: paper.id,
      exportId: record.id,
    });
    await db.paperExport
      .update({
        where: { id: record.id },
        data: {
          status: "FAILED",
          error: message.slice(0, 500),
          completedAt: new Date(),
        },
      })
      .catch(() => undefined);
    return {
      ok: false,
      error:
        "The PDF could not be generated. Check the server's browser installation and try again.",
    };
  }
}

export async function listPaperExports(
  paperId: string,
): Promise<ListPaperExportsResult> {
  const tenant = await getTenantContext();
  if (!tenant) {
    return { ok: false, error: "Your session expired. Sign in again." };
  }

  const viewer = {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };
  const viewScope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperView,
  );

  const paper = await db.paper.findFirst({
    where: {
      id: paperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      id: true,
      institutionId: true,
      createdById: true,
      exam: { select: { assigneeId: true, createdById: true } },
    },
  });
  if (!paper || !canAccessPaper(viewer, viewScope, paper)) {
    return { ok: false, error: "This paper is unavailable." };
  }

  const records = await db.paperExport.findMany({
    where: { paperId: paper.id, institutionId: tenant.institution.id },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      fileName: true,
      version: true,
      status: true,
      sizeBytes: true,
      error: true,
      createdAt: true,
      requestedBy: { select: { name: true } },
    },
  });

  return {
    ok: true,
    exports: records.map((record) => ({
      id: record.id,
      fileName: record.fileName,
      version: record.version,
      status: record.status,
      sizeBytes: record.sizeBytes,
      error: record.error,
      createdAt: record.createdAt.toISOString(),
      requestedByName: record.requestedBy?.name ?? null,
      url: record.status === "READY" ? downloadPath(record.id) : null,
    })),
  };
}
