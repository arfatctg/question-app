"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  Loader2,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/client";
import {
  disableTwoFactor,
  startTwoFactorSetup,
  verifyTwoFactorSetup,
} from "@/lib/auth-actions";
import { emptyActionState } from "@/lib/form-state";

type SetupData = { secret: string; otpauth: string; qr: string };

export function TwoFactorCard({ enabled }: { enabled: boolean }) {
  const t = useT();
  const router = useRouter();
  const [setup, setSetup] = React.useState<SetupData | null>(null);
  const [setupError, setSetupError] = React.useState<string | null>(null);
  const [starting, setStarting] = React.useState(false);
  const [verifyState, verifyAction, verifying] = React.useActionState(
    verifyTwoFactorSetup,
    emptyActionState,
  );
  const [disableState, disableAction, disabling] = React.useActionState(
    disableTwoFactor,
    emptyActionState,
  );

  React.useEffect(() => {
    if (verifyState.success || disableState.success) router.refresh();
  }, [verifyState.success, disableState.success, router]);

  function beginSetup() {
    setSetupError(null);
    setStarting(true);
    startTwoFactorSetup()
      .then((result) => {
        if ("error" in result) setSetupError(result.error);
        else setSetup(result);
      })
      .catch(() => setSetupError(t("Could not start setup. Try again.")))
      .finally(() => setStarting(false));
  }

  return (
    <div className="rounded-card bg-card p-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-full bg-white">
          {enabled ? (
            <ShieldCheck className="size-5" />
          ) : (
            <ShieldOff className="size-5" />
          )}
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">
            {t("Two-factor authentication")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t(
              "Require a 6-digit code from an authenticator app when signing in.",
            )}
          </p>
        </div>
        <Badge variant={enabled ? "success" : "muted"} className="ml-auto">
          {enabled ? t("Enabled") : t("Off")}
        </Badge>
      </div>

      {enabled ? (
        <form action={disableAction} className="mt-5 flex flex-col gap-3">
          {disableState.error ? (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {t.text(disableState.error)}
            </p>
          ) : null}
          {disableState.success ? (
            <p className="flex items-center gap-2 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
              <Check className="size-4 shrink-0" />
              {t.text(disableState.success)}
            </p>
          ) : null}
          <div className="flex flex-col gap-2 sm:max-w-sm">
            <Label htmlFor="confirm-password">
              {t("Confirm your password")}
            </Label>
            <Input
              id="confirm-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="••••••••"
              className="bg-white"
            />
          </div>
          <Button
            type="submit"
            variant="outline"
            disabled={disabling}
            className="w-fit bg-white"
          >
            {disabling ? <Loader2 className="animate-spin" /> : null}
            {t("Disable two-factor")}
          </Button>
        </form>
      ) : setup ? (
        <div className="mt-5 flex flex-col gap-5">
          <div className="rounded-3xl bg-white p-5">
            <p className="text-sm font-medium">{t("1. Scan this QR code")}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t(
                "Use Google Authenticator, Microsoft Authenticator or any TOTP app.",
              )}
            </p>
            <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
              <Image
                src={setup.qr}
                alt={t("Two-factor authentication QR code")}
                width={168}
                height={168}
                unoptimized
                className="rounded-2xl border border-border bg-white p-2"
              />
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {t("Or enter this key")}
                </p>
                <code className="block rounded-xl bg-surface px-3 py-2 font-mono text-sm break-all">
                  {setup.secret}
                </code>
              </div>
            </div>
          </div>

          <form action={verifyAction} className="flex flex-col gap-3">
            <p className="text-sm font-medium">
              {t("2. Enter the 6-digit code")}
            </p>
            {verifyState.error ? (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                {t.text(verifyState.error)}
              </p>
            ) : null}
            {verifyState.success ? (
              <p className="flex items-center gap-2 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
                <Check className="size-4 shrink-0" />
                {t.text(verifyState.success)}
              </p>
            ) : null}
            <Input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              maxLength={7}
              required
              placeholder="000000"
              aria-label={t("Six-digit authenticator code")}
              className="w-40 bg-white text-center font-mono text-lg tracking-[0.3em]"
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={verifying}>
                {verifying ? <Loader2 className="animate-spin" /> : null}
                {t("Turn on two-factor")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setSetup(null)}
              >
                {t("Cancel")}
              </Button>
            </div>
          </form>
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-3">
          {setupError ? (
            <p
              role="alert"
              className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {setupError}
            </p>
          ) : null}
          <p className="text-sm text-muted-foreground">
            {t(
              "You will scan a QR code with your authenticator app, then confirm a code from it.",
            )}
          </p>
          <Button
            type="button"
            onClick={beginSetup}
            disabled={starting}
            className="w-fit"
          >
            {starting ? <Loader2 className="animate-spin" /> : null}
            {starting ? t("Preparing…") : t("Set up two-factor")}
          </Button>
        </div>
      )}
    </div>
  );
}
