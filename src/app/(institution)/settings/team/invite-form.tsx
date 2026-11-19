"use client";

import * as React from "react";
import { AlertCircle, Check, Copy, Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/i18n/client";
import { inviteStaff } from "@/lib/auth-actions";
import { emptyActionState } from "@/lib/form-state";

type RoleOption = { key: string; name: string };

export function InviteStaffForm({ roles }: { roles: RoleOption[] }) {
  const t = useT();
  const [state, formAction, pending] = React.useActionState(
    inviteStaff,
    emptyActionState,
  );
  const [copied, setCopied] = React.useState(false);

  async function copyInviteUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success(t("Invitation link copied."));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("Could not copy the link. Select it and copy manually."));
    }
  }

  return (
    <div className="rounded-card bg-card p-6">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-full bg-white">
          <UserPlus className="size-4" />
        </span>
        <div>
          <h2 className="text-lg font-semibold">{t("Invite a teammate")}</h2>
          <p className="text-sm text-muted-foreground">
            {t(
              "They receive a link to create an account and join your institution.",
            )}
          </p>
        </div>
      </div>

      <form action={formAction} className="mt-5 flex flex-col gap-4">
        {state.error ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {t.text(state.error)}
          </p>
        ) : null}
        {state.success ? (
          <div className="flex flex-col gap-3 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
            <p className="flex items-center gap-2 font-medium">
              <Check className="size-4 shrink-0" />
              {t.text(state.success)}
            </p>
            {state.inviteUrl ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="min-w-0 flex-1 truncate rounded-xl bg-white/70 px-3 py-2 text-xs">
                  {state.inviteUrl}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="bg-white"
                  onClick={() => copyInviteUrl(state.inviteUrl!)}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? t("Copied") : t("Copy link")}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
          <div className="flex flex-col gap-2">
            <Label htmlFor="invite-email">{t("Email address")}</Label>
            <Input
              id="invite-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder={t("teacher@school.edu")}
              className="bg-white"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="invite-role">{t("Role")}</Label>
            <Select name="roleKey" defaultValue="teacher">
              <SelectTrigger id="invite-role" className="bg-white">
                <SelectValue placeholder={t("Choose a role")} />
              </SelectTrigger>
              <SelectContent>
                {roles.map((role) => (
                  <SelectItem key={role.key} value={role.key}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <Button type="submit" disabled={pending} className="w-fit">
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending ? t("Sending…") : t("Send invitation")}
        </Button>
      </form>
    </div>
  );
}
