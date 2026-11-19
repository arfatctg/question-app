import type { Metadata } from "next";
import { getT } from "@/i18n/server";
import { LoginForm } from "./login-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Sign in") };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; reset?: string }>;
}) {
  const [params, t] = await Promise.all([searchParams, getT()]);
  const callbackUrl =
    params.callbackUrl?.startsWith("/") && !params.callbackUrl.startsWith("//")
      ? params.callbackUrl
      : undefined;

  return (
    <div className="flex flex-col gap-8">
      <LoginForm
        callbackUrl={callbackUrl}
        resetSuccess={params.reset === "1"}
      />

      {process.env.NODE_ENV !== "production" ? (
        <div className="rounded-2xl border border-border/70 bg-white/60 px-4 py-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">{t("Demo accounts")}</p>
          <p className="mt-1">
            Platform admin: admin@questionpaper.app · ChangeMe123!
          </p>
          <p>
            School admin: head@sunrise.edu · Teacher: teacher@sunrise.edu
          </p>
        </div>
      ) : null}
    </div>
  );
}
