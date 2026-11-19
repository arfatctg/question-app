import { ShieldOff, SlidersHorizontal, Sparkles } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import {
  revokeGenerationGrant,
  saveGenerationGrant,
} from "@/lib/master/generation-grant-actions";
import { QUOTA, readQuota } from "@/lib/quota";

const DEFAULT_QUESTIONS = 300;
const DEFAULT_RUNS = 20;

function UsageMeter({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: number | null;
}) {
  const pct =
    limit === null || limit === 0
      ? 0
      : Math.min(100, Math.round((used / limit) * 100));
  const tone = pct >= 100 ? "bg-destructive" : pct >= 80 ? "bg-warning" : "bg-brand";

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {used.toLocaleString("en-BD")}
          {" / "}
          {limit === null ? "unlimited" : limit.toLocaleString("en-BD")}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface">
        <div
          className={`h-full rounded-full ${tone}`}
          style={{ width: limit === null ? "12%" : `${Math.max(pct, 2)}%` }}
        />
      </div>
    </div>
  );
}

export async function GenerationTab({
  institutionId,
  institutionName,
}: {
  institutionId: string;
  institutionName: string;
}) {
  const t = await getT();
  const locale = await getLocale();
  const [grant, roles, questionsQuota, runsQuota] = await Promise.all([
    db.aiGenerationGrant.findUnique({
      where: { institutionId },
      select: {
        enabled: true,
        questionsLimit: true,
        runsLimit: true,
        updatedAt: true,
        roles: { select: { role: { select: { id: true, name: true } } } },
      },
    }),
    db.role.findMany({
      where: {
        scope: "INSTITUTION",
        OR: [{ institutionId: null }, { institutionId }],
      },
      select: { id: true, key: true, name: true, institutionId: true },
    }),
    readQuota(institutionId, QUOTA.generation),
    readQuota(institutionId, QUOTA.generationRun),
  ]);

  roles.sort((a, b) => {
    if (a.institutionId === b.institutionId) return a.name.localeCompare(b.name);
    return a.institutionId === null ? -1 : 1;
  });

  const grantedRoleIds = new Set(grant?.roles.map((row) => row.role.id) ?? []);
  const defaultRoleIds =
    grant === null
      ? new Set(roles.filter((role) => role.key === "school_admin").map((role) => role.id))
      : grantedRoleIds;
  const grantedRoleNames = grant?.roles.map((row) => row.role.name) ?? [];

  const saveDialog = (
    <ActionDialog
      trigger={
        <Button variant={grant ? "outline" : "default"}>
          {grant ? <SlidersHorizontal /> : <Sparkles />}
          {grant ? t("Edit access") : t("Grant access")}
        </Button>
      }
      title={
        grant
          ? t("AI generation for {name}", { name: institutionName })
          : t("Grant AI generation to {name}", { name: institutionName })
      }
      description={t("The chosen roles can generate questions from published book chapters. Limits reset on the 1st of every month.")}
      action={saveGenerationGrant}
      submitLabel={grant ? t("Save access") : t("Grant access")}
      wide
    >
      <input type="hidden" name="institutionId" value={institutionId} />
      <FormGrid>
        <Field
          label={t("Questions per month")}
          htmlFor="grant-questions"
          hint={t("0 blocks every generation.")}
        >
          <Input
            id="grant-questions"
            name="questionsLimit"
            type="number"
            min={0}
            max={100000}
            defaultValue={grant?.questionsLimit ?? DEFAULT_QUESTIONS}
            required
          />
        </Field>
        <Field
          label={t("Runs per month")}
          htmlFor="grant-runs"
          hint={t("One run produces up to 30 questions.")}
        >
          <Input
            id="grant-runs"
            name="runsLimit"
            type="number"
            min={0}
            max={10000}
            defaultValue={grant?.runsLimit ?? DEFAULT_RUNS}
            required
          />
        </Field>
        {grant ? (
          <Field label={t("Status")} htmlFor="grant-status" className="sm:col-span-2">
            <Select name="enabled" defaultValue={grant.enabled ? "1" : "0"}>
              <SelectTrigger id="grant-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">{t("Active")}</SelectItem>
                <SelectItem value="0">{t("Paused")}</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        ) : null}
      </FormGrid>

      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{t("Who may generate")}</p>
        {roles.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("This institution has no institution-scoped roles yet.")}
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {roles.map((role) => (
              <label
                key={role.id}
                className="flex items-start gap-2.5 rounded-xl border border-border/60 px-3 py-2 text-sm"
              >
                <Checkbox
                  name="roleIds"
                  value={role.id}
                  defaultChecked={defaultRoleIds.has(role.id)}
                  className="mt-0.5"
                />
                <span className="flex flex-col">
                  <span>{role.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {role.institutionId === null ? t("Shared role") : t("Custom role")}
                    {role.key === "school_admin"
                      ? t(" · includes institution admin")
                      : ""}
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {t("Platform admins can always generate from this institution's books in support mode. Tick no role to leave generation closed.")}
        </p>
      </div>
    </ActionDialog>
  );

  const revokeDialog = grant ? (
    <ActionDialog
      trigger={
        <Button variant="outline">
          <ShieldOff />
          {t("Revoke")}
        </Button>
      }
      title={t("Revoke AI generation for {name}", { name: institutionName })}
      description={t("The institution loses the generation tab immediately. This month's usage counters stay for the audit trail.")}
      action={revokeGenerationGrant}
      submitLabel={t("Revoke access")}
    >
      <input type="hidden" name="institutionId" value={institutionId} />
      <p className="text-sm text-muted-foreground">
        {t("Questions already added to the library are not affected.")}
      </p>
    </ActionDialog>
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-xl font-medium">{t("AI question generation")}</h2>
            {grant ? (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={grant.enabled ? "success" : "muted"}>
                  {grant.enabled ? t("Active") : t("Paused")}
                </Badge>
                <span className="text-sm">
                  {t("{questions} questions and {runs} runs per month", {
                    questions: grant.questionsLimit.toLocaleString("en-BD"),
                    runs: grant.runsLimit.toLocaleString("en-BD"),
                  })}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("updated {date}", {
                    date: formatDate(locale, grant.updatedAt),
                  })}
                </span>
              </div>
            ) : (
              <p className="max-w-prose text-sm text-muted-foreground">
                {t("Not granted. Without a grant, this institution's staff cannot generate questions from their textbooks — the platform team can still generate for the global bank.")}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {saveDialog}
            {revokeDialog}
          </div>
        </div>

        {grant ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <UsageMeter
                label={t("Questions this month")}
                used={questionsQuota.used}
                limit={questionsQuota.limit}
              />
              <UsageMeter
                label={t("Runs this month")}
                used={runsQuota.used}
                limit={runsQuota.limit}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              {grantedRoleNames.length === 0
                ? t("Resets on {date}. No role is ticked, so nobody in this institution can generate yet.", {
                    date: formatDate(locale, questionsQuota.periodEnd),
                  })
                : t("Resets on {date}. Available to {roles}.", {
                    date: formatDate(locale, questionsQuota.periodEnd),
                    roles: grantedRoleNames.join(", "),
                  })}
            </p>
          </>
        ) : (
          <div className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
            {t("Generation reads the text of published books only. Chapters without text are skipped, and every run is reviewed before questions reach the institution's library.")}
          </div>
        )}
      </Card>
    </div>
  );
}
