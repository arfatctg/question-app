import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getT } from "@/i18n/server";
import { cn } from "@/lib/utils";
import { dismissOnboarding } from "./onboarding-actions";

export type OnboardingStep = {
  title: string;
  description: string;
  href: string;
  cta: string;
  done: boolean;
};

export async function OnboardingChecklist({
  steps,
}: {
  steps: OnboardingStep[];
}) {
  const t = await getT();
  const doneCount = steps.filter((step) => step.done).length;
  const percent = Math.round((doneCount / steps.length) * 100);
  const progress = t("{done} of {total} steps done", {
    done: doneCount,
    total: steps.length,
  });

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <CardTitle>{t("Getting started")}</CardTitle>
          <CardDescription>
            {t(
              "{done} of {total} steps done. Finish these to get your first paper out the door.",
              { done: doneCount, total: steps.length },
            )}
          </CardDescription>
        </div>
        <form action={dismissOnboarding}>
          <button
            type="submit"
            className="rounded-lg px-2 py-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
          >
            {t("Dismiss")}
          </button>
        </form>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div
          role="progressbar"
          aria-label={t("Onboarding progress")}
          aria-valuenow={doneCount}
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuetext={progress}
          className="h-2 w-full overflow-hidden rounded-full bg-surface"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${percent}%` }}
          />
        </div>

        <ol className="flex flex-col gap-3">
          {steps.map((step) => (
            <li key={step.title} className="flex items-start gap-3">
              {step.done ? (
                <CheckCircle2
                  aria-hidden
                  className="mt-0.5 size-5 shrink-0 text-primary"
                />
              ) : (
                <Circle
                  aria-hidden
                  className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                />
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "text-sm font-medium",
                    step.done && "text-muted-foreground line-through",
                  )}
                >
                  {step.title}
                  {step.done ? (
                    <span className="sr-only"> {t("(done)")}</span>
                  ) : null}
                </p>
                {step.done ? null : (
                  <p className="text-xs text-muted-foreground">
                    {step.description}
                  </p>
                )}
              </div>
              {step.done ? null : (
                <Link
                  href={step.href}
                  className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
                >
                  {step.cta}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
