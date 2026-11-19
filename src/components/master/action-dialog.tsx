"use client";

import * as React from "react";
import { AlertCircle, Check, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/client";
import { emptyActionState, type ActionState } from "@/lib/form-state";

type ActionDialogProps = {
  trigger: React.ReactNode;
  title: string;
  description?: string;
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  submitLabel?: string;
  wide?: boolean;
  closeOnSuccess?: boolean;
};

export function ActionDialog({
  trigger,
  title,
  description,
  action,
  children,
  submitLabel,
  wide = false,
  closeOnSuccess = true,
}: ActionDialogProps) {
  const [open, setOpen] = React.useState(false);
  const [instance, setInstance] = React.useState(0);
  const close = React.useCallback(() => setOpen(false), []);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setInstance((value) => value + 1);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className={wide ? "max-w-2xl" : undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        {open ? (
          <DialogBody
            key={instance}
            action={action}
            submitLabel={submitLabel}
            closeOnSuccess={closeOnSuccess}
            onClose={close}
          >
            {children}
          </DialogBody>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function DialogBody({
  action,
  submitLabel,
  closeOnSuccess,
  onClose,
  children,
}: {
  action: ActionDialogProps["action"];
  submitLabel: string | undefined;
  closeOnSuccess: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  const [state, formAction, pending] = React.useActionState(
    action,
    emptyActionState,
  );
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (state.success && closeOnSuccess) onClose();
    if (state.error) toast.error(state.error);
  }, [state, closeOnSuccess, onClose]);

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(t("Copied."));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("Could not copy. Select the text and copy manually."));
    }
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {state.error}
        </p>
      ) : null}

      {state.success && !closeOnSuccess ? (
        <div className="flex flex-col gap-3 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
          <p className="flex items-center gap-2 font-medium">
            <Check className="size-4 shrink-0" />
            {state.success}
          </p>
          {state.inviteUrl ? (
            <SecretRow label={t("Invitation link")} value={state.inviteUrl} copied={copied} onCopy={copy} />
          ) : null}
          {state.tempPassword ? (
            <SecretRow label={t("Temporary password")} value={state.tempPassword} copied={copied} onCopy={copy} />
          ) : null}
        </div>
      ) : null}

      {children}

      <DialogFooter>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending ? t("Saving…") : (submitLabel ?? t("Save"))}
        </Button>
      </DialogFooter>
    </form>
  );
}

function SecretRow({
  label,
  value,
  copied,
  onCopy,
}: {
  label: string;
  value: string;
  copied: boolean;
  onCopy: (value: string) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium tracking-wide uppercase">{label}</span>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <code className="min-w-0 flex-1 truncate rounded-xl bg-white/70 px-3 py-2 text-xs">
          {value}
        </code>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="bg-white"
          onClick={() => onCopy(value)}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? t("Copied") : t("Copy")}
        </Button>
      </div>
    </div>
  );
}
