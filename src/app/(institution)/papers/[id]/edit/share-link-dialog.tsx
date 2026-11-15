"use client";

import * as React from "react";
import { Check, Copy, ExternalLink, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createPaperShareLink,
  revokePaperShareLink,
} from "@/lib/paper-share-actions";

export function ShareLinkDialog({
  paperId,
  open,
  onOpenChange,
  initialUrl,
}: {
  paperId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialUrl: string | null;
}) {
  const [url, setUrl] = React.useState(initialUrl);
  const [pending, startTransition] = React.useTransition();
  const [copied, setCopied] = React.useState(false);

  async function copyUrl(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("Link copied.");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy the link. Select it and copy manually.");
    }
  }

  function createLink() {
    startTransition(async () => {
      const result = await createPaperShareLink(paperId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setUrl(result.url);
      toast.success("Print-ready link created.");
    });
  }

  function disableLink() {
    startTransition(async () => {
      const result = await revokePaperShareLink(paperId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setUrl(null);
      toast.success("Link disabled. Anyone who had it can no longer open it.");
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Print-ready link</DialogTitle>
          <DialogDescription>
            Opens the paper without signing in, with a Print button and a PDF
            download. Answers are never included. Anyone with the link can open
            it, so disable it when the printing is done.
          </DialogDescription>
        </DialogHeader>

        {url ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <code className="min-w-0 flex-1 truncate rounded-xl bg-surface px-3 py-2 text-xs">
                {url}
              </code>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => copyUrl(url)}
              >
                {copied ? <Check /> : <Copy />}
                {copied ? "Copied" : "Copy link"}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button asChild size="sm" variant="outline">
                <a href={url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink />
                  Open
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
                Disable link
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              No link yet. Create one and send it to the printing shop.
            </p>
            <Button
              type="button"
              variant="brand"
              className="w-fit"
              onClick={createLink}
              disabled={pending}
            >
              {pending ? <Loader2 className="animate-spin" /> : <Link2 />}
              {pending ? "Creating…" : "Create print-ready link"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
