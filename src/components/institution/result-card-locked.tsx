import Link from "next/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getT } from "@/i18n/server";

export async function FeatureLocked({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  const t = await getT();
  return (
    <Card className="mx-auto my-8 flex max-w-lg flex-col items-center gap-4 p-8 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Lock className="size-6" />
      </div>
      <div className="space-y-1.5">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Button asChild variant="brand" size="sm">
        <Link href="/settings/subscription">{t("View subscription")}</Link>
      </Button>
    </Card>
  );
}

export async function ResultCardLocked() {
  const t = await getT();
  return (
    <FeatureLocked
      title={t("Result Card module is locked")}
      description={t(
        "Your current plan does not include the Result Card module (Students, Marks, Admit Cards, Results & Promotion). Upgrade your plan to unlock it.",
      )}
    />
  );
}

export async function AttendanceLocked() {
  const t = await getT();
  return (
    <FeatureLocked
      title={t("Attendance module is locked")}
      description={t(
        "Your current plan does not include the Attendance module. Upgrade your plan or contact support to unlock daily student attendance.",
      )}
    />
  );
}
