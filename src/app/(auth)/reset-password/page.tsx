import type { Metadata } from "next";
import Link from "next/link";
import { getT } from "@/i18n/server";
import { ResetPasswordForm } from "./reset-password-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Choose a new password") };
}

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ token }, t] = await Promise.all([searchParams, getT()]);

  if (!token) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-3xl font-semibold tracking-tight">
          {t("Reset link is missing")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("Open the link from your reset email, or request a new one.")}
        </p>
        <Link
          href="/forgot-password"
          className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
        >
          {t("Request a new link")}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">
          {t("Choose a new password")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("Use at least 8 characters with a letter and a number.")}
        </p>
      </div>
      <ResetPasswordForm token={token} />
    </div>
  );
}
