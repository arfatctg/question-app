"use client";

import * as React from "react";
import { AlertCircle, Check, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changeOwnPasswordAction } from "@/lib/auth-actions";
import { emptyActionState } from "@/lib/form-state";

export function ChangePasswordCard() {
  const [state, formAction, pending] = React.useActionState(
    changeOwnPasswordAction,
    emptyActionState,
  );
  const [showCurrent, setShowCurrent] = React.useState(false);
  const [showNew, setShowNew] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);
  const formRef = React.useRef<HTMLFormElement>(null);

  React.useEffect(() => {
    if (state.success) {
      toast.success(state.success);
      formRef.current?.reset();
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state]);

  return (
    <div className="rounded-card bg-card p-6">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand">
          <KeyRound className="size-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold">Change password</h2>
          <p className="text-sm text-muted-foreground">
            Update your sign-in password. Use at least 8 characters with letters
            and numbers.
          </p>
        </div>
      </div>

      <form ref={formRef} action={formAction} className="mt-5 space-y-4">
        {state.error ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {state.error}
          </p>
        ) : null}

        {state.success ? (
          <p
            role="status"
            className="flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
          >
            <Check className="size-4 shrink-0" />
            {state.success}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="own-current-password">Current password</Label>
          <div className="relative">
            <Input
              id="own-current-password"
              name="currentPassword"
              type={showCurrent ? "text" : "password"}
              autoComplete="current-password"
              required
              className="bg-white pr-10"
            />
            <button
              type="button"
              onClick={() => setShowCurrent((v) => !v)}
              aria-label={showCurrent ? "Hide password" : "Show password"}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showCurrent ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </button>
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="own-new-password">New password</Label>
            <div className="relative">
              <Input
                id="own-new-password"
                name="newPassword"
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                minLength={8}
                required
                placeholder="Min. 8 chars (letter + number)"
                className="bg-white pr-10"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showNew ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="own-confirm-password">Confirm new password</Label>
            <div className="relative">
              <Input
                id="own-confirm-password"
                name="confirmPassword"
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                minLength={8}
                required
                placeholder="Re-enter new password"
                className="bg-white pr-10"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showConfirm ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" variant="brand" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            {pending ? "Updating…" : "Update password"}
          </Button>
        </div>
      </form>
    </div>
  );
}
