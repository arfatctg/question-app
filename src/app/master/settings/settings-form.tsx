"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { emptyActionState } from "@/lib/form-state";

export function SettingsForm({
  action,
  submitLabel,
  children,
}: {
  action: (state: typeof emptyActionState, formData: FormData) => Promise<typeof emptyActionState>;
  submitLabel: string;
  children: React.ReactNode;
}) {
  const t = useT();
  const [state, formAction, pending] = React.useActionState(action, emptyActionState);

  React.useEffect(() => {
    if (state.error) toast.error(t.text(state.error));
    else if (state.success) toast.success(t.text(state.success));
  }, [state, t]);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.error ? (
        <p
          role="alert"
          className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {t.text(state.error)}
        </p>
      ) : null}
      {children}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending ? t("Saving…") : submitLabel}
        </Button>
      </div>
    </form>
  );
}
