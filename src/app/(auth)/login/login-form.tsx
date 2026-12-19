"use client";

import * as React from "react";
import Link from "next/link";
import { useActionState } from "react";
import { AlertCircle, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { RegisterForm } from "@/components/auth/register-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/client";
import { authenticate } from "@/lib/auth-actions";
import { emptyActionState } from "@/lib/form-state";

export function LoginForm({
  callbackUrl,
  resetSuccess,
}: {
  callbackUrl?: string;
  resetSuccess?: boolean;
}) {
  const t = useT();
  const [tab, setTab] = React.useState<"login" | "register">("login");
  const [state, dispatch, actionPending] = useActionState(
    authenticate,
    emptyActionState,
  );
  const [transitionPending, startTransition] = React.useTransition();
  const [showPassword, setShowPassword] = React.useState(false);
  const [totpVisible, setTotpVisible] = React.useState(false);

  const pending = actionPending || transitionPending;

  // Dispatched manually so the password survives the 2FA challenge: React
  // resets uncontrolled fields after a form `action` completes.
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => dispatch(formData));
  }

  React.useEffect(() => {
    if (state.requires2fa) setTotpVisible(true);
  }, [state.requires2fa]);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 rounded-xl border border-border/70 bg-muted/40 p-1">
        <button
          type="button"
          onClick={() => setTab("login")}
          className={`rounded-lg py-2 text-sm font-medium transition-colors ${
            tab === "login"
              ? "bg-white text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {t("Sign in")}
        </button>
        <button
          type="button"
          onClick={() => setTab("register")}
          className={`rounded-lg py-2 text-sm font-medium transition-colors ${
            tab === "register"
              ? "bg-white text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {t("Register")}
        </button>
      </div>

      {tab === "register" ? (
        <div className="flex flex-col gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">
              {t("Register")}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {t("Create your institution account to start building papers or purchasing a plan.")}
            </p>
          </div>
          <RegisterForm callbackUrl={callbackUrl} />
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t("Sign in")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("Use the account your institution created for you.")}
        </p>
      </div>

      {resetSuccess ? (
        <p className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
          {t("Your password was reset. Sign in with your new password.")}
        </p>
      ) : null}

      {state.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {state.error}
        </p>
      ) : null}

      <input type="hidden" name="callbackUrl" value={callbackUrl ?? ""} />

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

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">{t("Password")}</Label>
          <Link
            href="/forgot-password"
            className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {t("Forgot password?")}
          </Link>
        </div>
        <div className="relative">
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="••••••••"
            required
            className="bg-white pr-12"
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            aria-label={showPassword ? t("Hide password") : t("Show password")}
            className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
          >
            {showPassword ? (
              <EyeOff className="size-4" />
            ) : (
              <Eye className="size-4" />
            )}
          </button>
        </div>
      </div>

      {totpVisible ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="totp" className="gap-2">
            <ShieldCheck className="size-4" />
            {t("Two-factor code")}
          </Label>
          <Input
            id="totp"
            name="totp"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            placeholder="000000"
            autoFocus
            required
            className="bg-white tracking-[0.35em]"
          />
          <p className="text-xs text-muted-foreground">
            {t("Open your authenticator app and enter the current code.")}
          </p>
        </div>
      ) : null}

      <Button type="submit" disabled={pending} className="mt-1 h-12 w-full">
        {pending ? <Loader2 className="animate-spin" /> : null}
        {pending ? t("Signing in…") : t("Sign in")}
      </Button>
    </form>
      )}
    </div>
  );
}
