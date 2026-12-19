import Link from "next/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getT } from "@/i18n/server";

export async function ResultCardLocked() {
  const t = await getT();
  return (
    <Card className="mx-auto my-8 flex max-w-lg flex-col items-center gap-4 p-8 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Lock className="size-6" />
      </div>
      <div className="space-y-1.5">
        <h2 className="text-lg font-semibold">
          {t("Result Card module is locked")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t(
            "Your current plan does not include the Result Card module (Students, Marks, Admit Cards, Results & Promotion). Upgrade your plan to unlock it.",
          )}
        </p>
      </div>
      <Button asChild variant="brand" size="sm">
        <Link href="/settings/subscription">{t("View subscription")}</Link>
      </Button>
    </Card>
  );
}
