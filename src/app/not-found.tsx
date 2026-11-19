import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getT } from "@/i18n/server";

export default async function NotFound() {
  const t = await getT();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-sm font-semibold tracking-[0.2em] text-muted-foreground">
        404
      </p>
      <div className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">
          {t("Page not found")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("The page you are looking for does not exist or has moved.")}
        </p>
      </div>
      <Button asChild>
        <Link href="/home">{t("Back to home")}</Link>
      </Button>
    </div>
  );
}
