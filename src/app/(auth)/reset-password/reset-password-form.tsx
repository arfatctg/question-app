"use client";

import { useActionState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/client";
import { resetPassword } from "@/lib/auth-actions";
import { emptyActionState } from "@/lib/form-state";

export function ResetPasswordForm({ token }: { token: string }) {
  const t = useT();
  const [state, formAction, pending] = useActionState(
    resetPassword,
    emptyActionState,
  );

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

      <input type="hidden" name="token" value={token} />

      <div className="flex flex-col gap-2">
        <Label htmlFor="password">{t("New password")}</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          placeholder="••••••••"
          required
          className="bg-white"
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="confirmPassword">{t("Confirm new password")}</Label>
        <Input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          placeholder="••••••••"
          required
          className="bg-white"
        />
      </div>

      <Button type="submit" disabled={pending} className="h-12 w-full">
        {pending ? <Loader2 className="animate-spin" /> : null}
        {pending ? t("Saving…") : t("Reset password")}
      </Button>
    </form>
  );
}
