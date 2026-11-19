import type { Metadata } from "next";
import Link from "next/link";
import { getT } from "@/i18n/server";
import { ForgotPasswordForm } from "./forgot-password-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Forgot password") };
}

export default async function ForgotPasswordPage() {
  const t = await getT();
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">
          {t("Forgot your password?")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t(
            "Enter your email and we will send you a link to choose a new password.",
          )}
        </p>
      </div>

      <ForgotPasswordForm />

      <p className="text-center text-sm text-muted-foreground">
        {t("Remembered it?")}{" "}
        <Link
          href="/login"
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          {t("Back to sign in")}
        </Link>
      </p>
    </div>
  );
}
