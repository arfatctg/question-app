"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { ClassRangePicker } from "@/components/institution/class-range-picker";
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
import { registerInstitutionAccount } from "@/lib/auth-actions";
import {
  DEFAULT_CLASS_LEVELS_BY_TYPE,
  INSTITUTION_TYPES,
  INSTITUTION_TYPE_LABEL,
  type InstitutionTypeValue,
} from "@/lib/institution-types";

export function RegisterForm({
  callbackUrl,
  onSuccess,
  submitLabel,
}: {
  callbackUrl?: string;
  onSuccess?: () => void;
  submitLabel?: string;
}) {
  const t = useT();
  const router = useRouter();
  const [institutionName, setInstitutionName] = React.useState("");
  const [institutionType, setInstitutionType] =
    React.useState<InstitutionTypeValue>("SCHOOL");
  const [enabledClassLevels, setEnabledClassLevels] = React.useState<number[]>(
    () => DEFAULT_CLASS_LEVELS_BY_TYPE.SCHOOL,
  );
  const [customClassesTouched, setCustomClassesTouched] = React.useState(false);
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await registerInstitutionAccount({
        institutionName,
        institutionType,
        enabledClassLevels,
        name,
        email,
        password,
        phone,
        callbackUrl,
      });
      if ("error" in res) {
        setError(res.error);
        return;
      }
      if (onSuccess) {
        router.refresh();
        onSuccess();
      } else {
        router.push(res.redirectTo);
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="reg-inst-name">{t("Institution name")}</Label>
          <Input
            id="reg-inst-name"
            value={institutionName}
            onChange={(e) => setInstitutionName(e.target.value)}
            placeholder={t("e.g. Sunrise High School")}
            required
            className="bg-white"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="reg-inst-type">{t("Institution type")}</Label>
          <Select
            value={institutionType}
            onValueChange={(v) => {
              const next = v as InstitutionTypeValue;
              setInstitutionType(next);
              if (!customClassesTouched) {
                setEnabledClassLevels(DEFAULT_CLASS_LEVELS_BY_TYPE[next]);
              }
            }}
          >
            <SelectTrigger id="reg-inst-type" className="bg-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {INSTITUTION_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {t.text(INSTITUTION_TYPE_LABEL[type])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label>{t("Classes taught")}</Label>
        <ClassRangePicker
          value={enabledClassLevels}
          onChange={(next) => {
            setCustomClassesTouched(true);
            setEnabledClassLevels(next);
          }}
          compact
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="reg-name">{t("Your name")}</Label>
          <Input
            id="reg-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("Full name")}
            required
            className="bg-white"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="reg-phone">{t("Phone")}</Label>
          <Input
            id="reg-phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="01XXXXXXXXX"
            minLength={6}
            maxLength={30}
            required
            className="bg-white"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reg-email">{t("Email")}</Label>
        <Input
          id="reg-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@school.edu"
          required
          className="bg-white"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reg-password">{t("Password")}</Label>
        <div className="relative">
          <Input
            id="reg-password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("At least 8 characters")}
            minLength={8}
            required
            className="bg-white pr-12"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? t("Hide password") : t("Show password")}
            className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
          >
            {showPassword ? (
              <EyeOff className="size-4" />
            ) : (
              <Eye className="size-4" />
            )}
          </button>
        </div>
      </div>

      <Button type="submit" disabled={pending} className="mt-1 h-12 w-full">
        {pending ? <Loader2 className="animate-spin" /> : null}
        {pending
          ? t("Creating account…")
          : (submitLabel ?? t("Create institution account"))}
      </Button>
    </form>
  );
}
