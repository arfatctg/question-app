"use client";

import * as React from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useT();

  React.useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-surface">
        <TriangleAlert className="size-6" />
      </span>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">{t("Something went wrong")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("The page could not be loaded. Try again, or come back in a moment.")}
        </p>
      </div>
      <Button onClick={reset}>{t("Try again")}</Button>
    </div>
  );
}
