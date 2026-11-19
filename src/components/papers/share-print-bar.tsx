"use client";

import { useState } from "react";
import { Download, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import type { Translate } from "@/i18n/translate";
import type { PaperPrintOptions } from "@/lib/pdf/print-options";

function fileNameFromHeader(header: string | null) {
  const encoded = header?.match(/filename\*=UTF-8''([^;]+)/i);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1]);
    } catch {
      // fall through to the plain name
    }
  }
  const plain = header?.match(/filename="([^"]+)"/i);
  return plain?.[1] || "question-paper.pdf";
}

function describe(t: Translate, options: PaperPrintOptions) {
  const parts = [
    options.orientation === "landscape" ? `A4 ${t("landscape")}` : "A4",
    t.plural(options.columns, {
      one: "{count} column",
      other: "{count} columns",
    }),
    options.answers === "none"
      ? t("answers not included")
      : t("answer key included"),
  ];
  return parts.join(" · ");
}

export function SharePrintBar({
  token,
  title,
  options,
}: {
  token: string;
  title: string;
  options: PaperPrintOptions;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  async function handleDownload() {
    setBusy(true);
    try {
      const response = await fetch(
        `/api/share/papers/${encodeURIComponent(token)}`,
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error ?? "");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileNameFromHeader(
        response.headers.get("content-disposition"),
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success(t("PDF downloaded."));
    } catch (error) {
      const message =
        error instanceof Error && error.message ? error.message : null;
      toast.error(t.text(message) || t("The PDF could not be generated."), {
        description: t("You can still use the Print button instead."),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sticky top-0 z-30 border-b border-border bg-white/90 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{title}</p>
          <p className="text-xs text-muted-foreground">
            {t("Print-ready copy")} · {describe(t, options)}
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer />
          {t("Print")}
        </Button>
        <Button
          variant="brand"
          size="sm"
          onClick={handleDownload}
          disabled={busy}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Download />}
          {busy ? t("Preparing…") : t("Download PDF")}
        </Button>
      </div>
    </div>
  );
}
