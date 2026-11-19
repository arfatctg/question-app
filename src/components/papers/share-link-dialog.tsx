"use client";

import * as React from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/client";
import {
  printOptionsToQuery,
  type PaperPrintOptions,
} from "@/lib/pdf/print-options";
import {
  createPaperShareLink,
  revokePaperShareLink,
} from "@/lib/paper-share-actions";

export type ShareLinkState = {
  url: string;
  options: PaperPrintOptions;
} | null;

export function ShareLinkDialog({
  paperId,
  open,
  onOpenChange,
  initial,
  currentOptions,
}: {
  paperId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: ShareLinkState;
  currentOptions: PaperPrintOptions;
}) {
  const t = useT();
  const [link, setLink] = React.useState<ShareLinkState>(initial);
  const [pending, startTransition] = React.useTransition();
  const [copied, setCopied] = React.useState(false);

  const matches =
    link !== null &&
    printOptionsToQuery(link.options) === printOptionsToQuery(currentOptions);
  const includesAnswers = currentOptions.answers !== "none";

  async function copyUrl(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(t("Link copied."));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("Could not copy the link. Select it and copy manually."));
    }
  }

  function saveLink() {
    startTransition(async () => {
      const result = await createPaperShareLink(paperId, currentOptions);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setLink({ url: result.url, options: currentOptions });
      toast.success(
        link
          ? t("Link updated to match this preview.")
          : t("Print-ready link created."),
      );
    });
  }

  function disableLink() {
    startTransition(async () => {
      const result = await revokePaperShareLink(paperId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setLink(null);
      toast.success(
        t("Link disabled. Anyone who had it can no longer open it."),
      );
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Print-ready link")}</DialogTitle>
          <DialogDescription>
            {t(
              "Opens this paper without signing in, printed exactly as previewed here. Anyone with the link can open it, so disable it when the printing is done.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {includesAnswers ? (
            <div className="flex gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
              <p>
                {currentOptions.answers === "inline"
                  ? t(
                      "This preview shows answers inline, so the link will include them.",
                    )
                  : t(
                      "This preview includes a separate answer key, so the link will include it.",
                    )}{" "}
                {t("Anyone with the link can read the answers.")}
              </p>
            </div>
          ) : null}

          {link && !matches ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/5 p-3 text-sm">
              <p className="min-w-0 flex-1">
                {t(
                  "This link still prints with the settings it was created with, not the ones on screen now.",
                )}
              </p>
              <Button
                type="button"
                size="sm"
                variant="brand"
                onClick={saveLink}
                disabled={pending}
              >
                {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                {t("Update link")}
              </Button>
            </div>
          ) : null}

          {link ? (
            <>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="min-w-0 flex-1 truncate rounded-xl bg-surface px-3 py-2 text-xs">
                  {link.url}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => copyUrl(link.url)}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? t("Copied") : t("Copy link")}
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild size="sm" variant="outline">
                  <a href={link.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink />
                    {t("Open")}
                  </a>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={disableLink}
                  disabled={pending}
                >
                  {pending ? <Loader2 className="animate-spin" /> : null}
                  {t("Disable link")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {t(
                  "No link yet. Create one with the settings above and send it to the printing shop.",
                )}
              </p>
              <Button
                type="button"
                variant="brand"
                className="w-fit"
                onClick={saveLink}
                disabled={pending}
              >
                {pending ? <Loader2 className="animate-spin" /> : <Link2 />}
                {pending ? t("Creating…") : t("Create print-ready link")}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
