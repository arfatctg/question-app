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
import { db } from "@/lib/db";
import { bdt } from "@/lib/master-labels";
import { createPlan, togglePlan, updatePlan } from "@/lib/master-actions";

export const metadata: Metadata = {
  title: "Plans",
};

export default async function PlansPage() {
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
          New plan
        </Button>
      }
      title="Create a subscription plan"
      description="Institutions are subscribed to one plan at a time. Retiring a plan keeps existing subscriptions running."
      action={createPlan}
      submitLabel="Create plan"
      wide
    >
      <PlanFields />
    </ActionDialog>
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Plans"
        description="Yearly subscription packages, question limits and trial length."
        actions={addPlan}
      />

      {plans.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title="No plans yet"
          description="Create a yearly package with a question allowance and optional trial period."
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
                      {plan.isActive ? "Active" : "Retired"}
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
                    / {plan.durationDays} days
                  </p>
                </div>
              </div>

              {plan.description ? (
                <p className="text-sm text-muted-foreground">{plan.description}</p>
              ) : null}

              <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-surface px-4 py-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Trial</dt>
                  <dd className="tabular-nums">
                    {plan.trialDays > 0 ? `${plan.trialDays} days` : "None"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Questions</dt>
                  <dd className="tabular-nums">
                    {plan.maxQuestions
                      ? plan.maxQuestions.toLocaleString("en-BD")
                      : "Unlimited"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Papers</dt>
                  <dd className="tabular-nums">
                    {plan.maxPapers
                      ? plan.maxPapers.toLocaleString("en-BD")
                      : "Unlimited"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Staff</dt>
                  <dd className="tabular-nums">{plan.maxStaff ?? "Unlimited"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Subscriptions</dt>
                  <dd className="tabular-nums">{plan._count.subscriptions}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <ActionDialog
                  trigger={
                    <Button variant="outline" size="sm">
                      <Pencil />
                      Edit plan
                    </Button>
                  }
                  title={`Edit ${plan.name}`}
                  description="Price and limits apply to renewals. Existing subscriptions keep their current period."
                  action={updatePlan}
                  submitLabel="Save plan"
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
                      ? `Retire ${plan.name}? It can no longer be picked for new subscriptions.`
                      : undefined
                  }
                >
                  {plan.isActive ? "Retire" : "Activate"}
                </ActionForm>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function PlanFields({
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
  const id = plan ? "edit" : "new";
  return (
    <FormGrid>
      <Field label="Plan name" htmlFor={`plan-name-${id}`}>
        <Input
          id={`plan-name-${id}`}
          name="name"
          placeholder="Starter yearly"
          defaultValue={plan?.name}
          required
        />
      </Field>
      <Field label="Price (BDT)" htmlFor={`plan-price-${id}`}>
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
      <Field label="Duration (days)" htmlFor={`plan-duration-${id}`}>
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
        label="Trial (days)"
        htmlFor={`plan-trial-${id}`}
        hint="0 gives new institutions no trial on this plan."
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
        label="Question limit"
        htmlFor={`plan-questions-${id}`}
        hint="0 means unlimited."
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
        label="Paper limit"
        htmlFor={`plan-papers-${id}`}
        hint="0 means unlimited."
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
        label="Staff limit"
        htmlFor={`plan-staff-${id}`}
        hint="0 means unlimited."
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
        label="Description"
        htmlFor={`plan-description-${id}`}
        className="sm:col-span-2"
      >
        <Textarea
          id={`plan-description-${id}`}
          name="description"
          rows={3}
          placeholder="What this package includes, shown on the institution's billing screen."
          defaultValue={plan?.description ?? ""}
        />
      </Field>
    </FormGrid>
  );
}
