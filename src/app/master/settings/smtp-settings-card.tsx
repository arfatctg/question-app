"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Plug,
  Send,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ActionForm } from "@/components/master/action-form";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import {
  clearSmtpSettings,
  saveSmtpSettings,
  testSmtpSettings,
} from "@/lib/master-actions";
import { SettingsForm } from "./settings-form";

type SmtpPreset = "custom" | "resend" | "gmail" | "hostinger" | "zoho";

const PRESETS: Record<
  SmtpPreset,
  { label: string; host: string; port: string; secure: boolean; userHint: string }
> = {
  custom: {
    label: "Custom SMTP",
    host: "",
    port: "587",
    secure: false,
    userHint: "SMTP username",
  },
  resend: {
    label: "Resend",
    host: "smtp.resend.com",
    port: "465",
    secure: true,
    userHint: "resend",
  },
  gmail: {
    label: "Gmail",
    host: "smtp.gmail.com",
    port: "465",
    secure: true,
    userHint: "you@gmail.com (use App Password)",
  },
  hostinger: {
    label: "Hosting / cPanel",
    host: "smtp.hostinger.com",
    port: "465",
    secure: true,
    userHint: "no-reply@yourdomain.com",
  },
  zoho: {
    label: "Zoho Mail",
    host: "smtp.zoho.com",
    port: "465",
    secure: true,
    userHint: "no-reply@yourdomain.com",
  },
};

export type SmtpInitialSettings = {
  preset: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  passLast4: string | null;
  from: string;
};

export function SmtpSettingsCard({
  initial,
  defaultTestEmail,
}: {
  initial: SmtpInitialSettings;
  defaultTestEmail: string;
}) {
  const t = useT();
  const [preset, setPreset] = React.useState<SmtpPreset>(
    (initial.preset in PRESETS ? initial.preset : "custom") as SmtpPreset,
  );
  const [host, setHost] = React.useState(initial.host);
  const [port, setPort] = React.useState(String(initial.port || 587));
  const [secure, setSecure] = React.useState(initial.secure);
  const [user, setUser] = React.useState(initial.user);
  const [from, setFrom] = React.useState(initial.from);
  const [showPass, setShowPass] = React.useState(false);

  const [testTo, setTestTo] = React.useState(defaultTestEmail);
  const [testing, setTesting] = React.useState(false);
  const [testResult, setTestResult] = React.useState<
    { ok: true; message: string } | { ok: false; error: string } | null
  >(null);

  function applyPreset(next: SmtpPreset) {
    setPreset(next);
    if (next === "custom") return;
    const cfg = PRESETS[next];
    setHost(cfg.host);
    setPort(cfg.port);
    setSecure(cfg.secure);
    if (next === "resend" && !user) {
      setUser("resend");
    }
  }

  async function handleTest() {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testSmtpSettings({ to: testTo });
      setTestResult(res);
      if (res.ok) toast.success(res.message);
      else toast.error(res.error);
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card className="gap-4 p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand">
          <Mail className="size-5" />
        </div>
        <div>
          <h2 className="text-lg font-medium">{t("SMTP email server")}</h2>
          <p className="text-sm text-muted-foreground">
            {t(
              "Configure Resend, Gmail, cPanel/hosting, or any custom SMTP server for password resets, invites, and notifications.",
            )}
          </p>
        </div>
      </div>

      {initial.host ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Plug className="size-4 text-emerald-700" />
            <span className="font-medium">
              {initial.host}:{initial.port}
            </span>
            {initial.passLast4 ? (
              <span className="font-mono text-xs text-muted-foreground">
                ••••{initial.passLast4}
              </span>
            ) : null}
          </div>
          <ActionForm action={clearSmtpSettings} variant="ghost">
            <Trash2 />
            {t("Remove SMTP")}
          </ActionForm>
        </div>
      ) : null}

      {/* Quick Presets */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(Object.keys(PRESETS) as SmtpPreset[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => applyPreset(key)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${
              preset === key
                ? "bg-primary text-primary-foreground"
                : "bg-surface text-muted-foreground hover:text-foreground"
            }`}
          >
            {PRESETS[key].label}
          </button>
        ))}
      </div>

      <SettingsForm action={saveSmtpSettings} submitLabel={t("Save SMTP")}>
        <input type="hidden" name="preset" value={preset} />
        <input type="hidden" name="secure" value={secure ? "true" : "false"} />
        <FormGrid>
          <Field label={t("SMTP host")} htmlFor="smtp-host">
            <Input
              id="smtp-host"
              name="host"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="smtp.resend.com"
              required
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("Port")} htmlFor="smtp-port">
              <Input
                id="smtp-port"
                name="port"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                required
              />
            </Field>
            <Field label={t("Encryption")} htmlFor="smtp-secure">
              <select
                id="smtp-secure"
                value={secure ? "ssl" : "starttls"}
                onChange={(e) => {
                  const nextSecure = e.target.value === "ssl";
                  setSecure(nextSecure);
                  if (nextSecure && port === "587") setPort("465");
                  if (!nextSecure && port === "465") setPort("587");
                }}
                className="h-11 w-full rounded-full border border-border bg-surface px-4 text-sm text-foreground"
              >
                <option value="ssl">SSL / TLS (465)</option>
                <option value="starttls">STARTTLS (587)</option>
              </select>
            </Field>
          </div>

          <Field label={t("Username")} htmlFor="smtp-user">
            <Input
              id="smtp-user"
              name="user"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              placeholder={PRESETS[preset].userHint}
              autoComplete="off"
            />
          </Field>

          <Field
            label={t("Password / API key")}
            htmlFor="smtp-pass"
            hint={
              initial.passLast4
                ? t("Leave blank to keep the saved password.")
                : undefined
            }
          >
            <div className="relative">
              <Input
                id="smtp-pass"
                name="pass"
                type={showPass ? "text" : "password"}
                placeholder={
                  initial.passLast4 ? "••••••••" : t("SMTP password or API key")
                }
                autoComplete="new-password"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPass((p) => !p)}
                aria-label={
                  showPass ? t("Hide password") : t("Show password")
                }
                className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showPass ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
          </Field>

          <Field
            label={t("From address")}
            htmlFor="smtp-from"
            className="sm:col-span-2"
            hint={t("e.g. EDUnEXAM <no-reply@yourdomain.com>")}
          >
            <Input
              id="smtp-from"
              name="from"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              placeholder="EDUnEXAM <no-reply@yourdomain.com>"
              required
            />
          </Field>
        </FormGrid>
      </SettingsForm>

      {/* Test Email Box */}
      <div className="space-y-3 rounded-2xl border border-border/70 bg-surface/40 p-4">
        <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t("Test SMTP connection")}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            type="email"
            value={testTo}
            onChange={(e) => setTestTo(e.target.value)}
            placeholder="you@example.com"
            className="bg-background sm:max-w-sm"
          />
          <Button
            type="button"
            variant="outline"
            disabled={testing || !testTo.trim()}
            onClick={handleTest}
            className="gap-2"
          >
            {testing ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
            {testing ? t("Sending test…") : t("Send test email")}
          </Button>
        </div>

        {testResult ? (
          testResult.ok ? (
            <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="size-4 shrink-0" />
              {testResult.message}
            </p>
          ) : (
            <p className="flex items-center gap-2 rounded-xl bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
              <AlertCircle className="size-4 shrink-0" />
              {testResult.error}
            </p>
          )
        ) : null}
      </div>
    </Card>
  );
}
