"use client";

import { useActionState } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/client";
import { requestPasswordReset } from "@/lib/auth-actions";
import { emptyActionState } from "@/lib/form-state";

export function ForgotPasswordForm() {
  const t = useT();
  const [state, formAction, pending] = useActionState(
    requestPasswordReset,
    emptyActionState,
  );

  if (state.success) {
    return (
      <p className="flex items-start gap-2 rounded-2xl bg-brand-50 px-4 py-4 text-sm text-brand-800">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
        {state.success}
      </p>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-5">
      {state.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {state.error}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="email">{t("Email")}</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@school.edu"
          required
          className="bg-white"
        />
      </div>

      <Button type="submit" disabled={pending} className="h-12 w-full">
        {pending ? <Loader2 className="animate-spin" /> : null}
        {pending ? t("Sending…") : t("Send reset link")}
      </Button>
    </form>
  );
}
