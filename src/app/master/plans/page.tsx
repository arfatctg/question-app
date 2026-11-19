import type { Metadata } from "next";
import { CreditCard, Pencil, Plus } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { bdt } from "@/lib/master-labels";
import { createPlan, togglePlan, updatePlan } from "@/lib/master-actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Plans") };
}

export default async function PlansPage() {
  const t = await getT();
  const plans = await db.plan.findMany({
    orderBy: [{ isActive: "desc" }, { priceBdt: "asc" }, { name: "asc" }],
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      priceBdt: true,
      durationDays: true,
      trialDays: true,
      maxQuestions: true,
      maxPapers: true,
      maxStaff: true,
      isActive: true,
      _count: { select: { subscriptions: true } },
    },
  });

  const addPlan = (
    <ActionDialog
      trigger={
        <Button>
          <Plus />
          {t("New plan")}
        </Button>
      }
      title={t("Create a subscription plan")}
      description={t("Institutions are subscribed to one plan at a time. Retiring a plan keeps existing subscriptions running.")}
      action={createPlan}
      submitLabel={t("Create plan")}
      wide
    >
      <PlanFields />
    </ActionDialog>
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Plans")}
        description={t("Yearly subscription packages, question limits and trial length.")}
        actions={addPlan}
      />

      {plans.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title={t("No plans yet")}
          description={t("Create a yearly package with a question allowance and optional trial period.")}
          action={addPlan}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {plans.map((plan) => (
            <Card key={plan.id} className="gap-4 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-medium">{plan.name}</h2>
                    <Badge variant={plan.isActive ? "success" : "muted"}>
                      {plan.isActive ? t("Active") : t("Retired")}
                    </Badge>
                  </div>
                  <p className="font-mono text-xs text-muted-foreground">
                    {plan.code}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xl font-semibold tabular-nums">
                    {bdt(plan.priceBdt)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t.plural(plan.durationDays, {
                      one: "/ {count} day",
                      other: "/ {count} days",
                    })}
                  </p>
                </div>
              </div>

              {plan.description ? (
                <p className="text-sm text-muted-foreground">{plan.description}</p>
              ) : null}

              <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-surface px-4 py-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">{t("Trial")}</dt>
                  <dd className="tabular-nums">
                    {plan.trialDays > 0
                      ? t.plural(plan.trialDays, {
                          one: "{count} day",
                          other: "{count} days",
                        })
                      : t("None")}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t("Questions")}</dt>
                  <dd className="tabular-nums">
                    {plan.maxQuestions
                      ? plan.maxQuestions.toLocaleString("en-BD")
                      : t("Unlimited")}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t("Papers")}</dt>
                  <dd className="tabular-nums">
                    {plan.maxPapers
                      ? plan.maxPapers.toLocaleString("en-BD")
                      : t("Unlimited")}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t("Staff")}</dt>
                  <dd className="tabular-nums">{plan.maxStaff ?? t("Unlimited")}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t("Subscriptions")}</dt>
                  <dd className="tabular-nums">{plan._count.subscriptions}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <ActionDialog
                  trigger={
                    <Button variant="outline" size="sm">
                      <Pencil />
                      {t("Edit plan")}
                    </Button>
                  }
                  title={t("Edit {name}", { name: plan.name })}
                  description={t("Price and limits apply to renewals. Existing subscriptions keep their current period.")}
                  action={updatePlan}
                  submitLabel={t("Save plan")}
                  wide
                >
                  <input type="hidden" name="planId" value={plan.id} />
                  <PlanFields plan={plan} />
                </ActionDialog>
                <ActionForm
                  action={togglePlan}
                  values={{ planId: plan.id }}
                  variant="ghost"
                  confirm={
                    plan.isActive
                      ? t("Retire {name}? It can no longer be picked for new subscriptions.", { name: plan.name })
                      : undefined
                  }
                >
                  {plan.isActive ? t("Retire") : t("Activate")}
                </ActionForm>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

async function PlanFields({
  plan,
}: {
  plan?: {
    name: string;
    description: string | null;
    priceBdt: number;
    durationDays: number;
    trialDays: number;
    maxQuestions: number | null;
    maxPapers: number | null;
    maxStaff: number | null;
  };
}) {
  const t = await getT();
  const id = plan ? "edit" : "new";
  return (
    <FormGrid>
      <Field label={t("Plan name")} htmlFor={`plan-name-${id}`}>
        <Input
          id={`plan-name-${id}`}
          name="name"
          placeholder={t("Starter yearly")}
          defaultValue={plan?.name}
          required
        />
      </Field>
      <Field label={t("Price (BDT)")} htmlFor={`plan-price-${id}`}>
        <Input
          id={`plan-price-${id}`}
          name="priceBdt"
          type="number"
          min={0}
          step={1}
          defaultValue={plan?.priceBdt ?? 0}
          required
        />
      </Field>
      <Field label={t("Duration (days)")} htmlFor={`plan-duration-${id}`}>
        <Input
          id={`plan-duration-${id}`}
          name="durationDays"
          type="number"
          min={1}
          defaultValue={plan?.durationDays ?? 365}
          required
        />
      </Field>
      <Field
        label={t("Trial (days)")}
        htmlFor={`plan-trial-${id}`}
        hint={t("0 gives new institutions no trial on this plan.")}
      >
        <Input
          id={`plan-trial-${id}`}
          name="trialDays"
          type="number"
          min={0}
          defaultValue={plan?.trialDays ?? 0}
        />
      </Field>
      <Field
        label={t("Question limit")}
        htmlFor={`plan-questions-${id}`}
        hint={t("0 means unlimited.")}
      >
        <Input
          id={`plan-questions-${id}`}
          name="maxQuestions"
          type="number"
          min={0}
          defaultValue={plan?.maxQuestions ?? 0}
        />
      </Field>
      <Field
        label={t("Paper limit")}
        htmlFor={`plan-papers-${id}`}
        hint={t("0 means unlimited.")}
      >
        <Input
          id={`plan-papers-${id}`}
          name="maxPapers"
          type="number"
          min={0}
          defaultValue={plan?.maxPapers ?? 0}
        />
      </Field>
      <Field
        label={t("Staff limit")}
        htmlFor={`plan-staff-${id}`}
        hint={t("0 means unlimited.")}
      >
        <Input
          id={`plan-staff-${id}`}
          name="maxStaff"
          type="number"
          min={0}
          defaultValue={plan?.maxStaff ?? 0}
        />
      </Field>
      <Field
        label={t("Description")}
        htmlFor={`plan-description-${id}`}
        className="sm:col-span-2"
      >
        <Textarea
          id={`plan-description-${id}`}
          name="description"
          rows={3}
          placeholder={t("What this package includes, shown on the institution's billing screen.")}
          defaultValue={plan?.description ?? ""}
        />
      </Field>
    </FormGrid>
  );
}
