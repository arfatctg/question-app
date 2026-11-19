"use client";

import Link from "next/link";
import { useActionState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/client";
import { acceptInvitation } from "@/lib/auth-actions";
import { emptyActionState } from "@/lib/form-state";

type Props = {
  token: string;
  email: string;
  defaultName: string;
  signedInEmail: string | null;
  needsAccount: boolean;
};

export function AcceptInviteForm({
  token,
  email,
  defaultName,
  signedInEmail,
  needsAccount,
}: Props) {
  const t = useT();
  const [state, formAction, pending] = useActionState(
    acceptInvitation,
    emptyActionState,
  );

  const emailMismatch = Boolean(signedInEmail && signedInEmail !== email);
  const signedInAsInvitee = Boolean(signedInEmail && signedInEmail === email);

  if (emailMismatch) {
    return (
      <div className="flex flex-col gap-4">
        <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {t(
            "You are signed in as {current}. This invitation belongs to {invited}. Sign out, then open the invitation link again.",
            { current: signedInEmail ?? "", invited: email },
          )}
        </p>
        <Link
          href="/login"
          className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
        >
          {t("Back to sign in")}
        </Link>
      </div>
    );
  }

  if (!signedInEmail && !needsAccount) {
    return (
      <div className="flex flex-col gap-4">
        <p className="rounded-2xl bg-white/70 px-4 py-3 text-sm text-muted-foreground">
          {t("An account already exists for {email}. Sign in to accept the invitation.", {
            email,
          })}
        </p>
        <Button asChild className="h-12 w-full">
          <Link href={`/login?callbackUrl=${encodeURIComponent(`/accept-invite?token=${token}`)}`}>
            {t("Sign in to accept")}
          </Link>
        </Button>
      </div>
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
      {state.success ? (
        <p className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
          {state.success}
        </p>
      ) : null}

      <input type="hidden" name="token" value={token} />

      <div className="flex flex-col gap-2">
        <Label htmlFor="name">{t("Full name")}</Label>
        <Input
          id="name"
          name="name"
          autoComplete="name"
          defaultValue={defaultName}
          required
          className="bg-white"
        />
      </div>

      {!signedInAsInvitee ? (
        <>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">{t("Create a password")}</Label>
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
            <Label htmlFor="confirmPassword">{t("Confirm password")}</Label>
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
        </>
      ) : null}

      <Button type="submit" disabled={pending} className="h-12 w-full">
        {pending ? <Loader2 className="animate-spin" /> : null}
        {pending ? t("Joining…") : t("Join as {email}", { email })}
      </Button>
    </form>
  );
}
