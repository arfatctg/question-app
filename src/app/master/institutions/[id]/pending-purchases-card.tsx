"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import {
  approvePendingPurchase,
  rejectPendingPurchase,
} from "@/lib/master-actions";
import {
  CLASS_GROUP_LABEL,
  parseEntitlements,
  PLAN_TIER_LABEL,
} from "@/lib/plan-pricing";

export interface PendingPurchaseRow {
  id: string;
  amountBdt: number;
  transactionId: string | null;
  createdAt: string;
  metadata: unknown;
  institution?: { id: string; name: string; code: string };
}

export function PendingPurchasesCard({
  rows,
}: {
  rows: PendingPurchaseRow[];
}) {
  const t = useT();
  const [busyId, setBusyId] = React.useState<string | null>(null);

  if (rows.length === 0) return null;

  async function handleApprove(id: string) {
    setBusyId(id);
    const res = await approvePendingPurchase(id);
    setBusyId(null);
    if ("error" in res) {
      toast.error(res.error);
      return;
    }
    toast.success(t("Purchase approved and activated."));
  }

  async function handleReject(id: string) {
    setBusyId(id);
    const res = await rejectPendingPurchase(id);
    setBusyId(null);
    if ("error" in res) {
      toast.error(res.error);
      return;
    }
    toast.success(t("Purchase request rejected."));
  }

  return (
    <div className="space-y-3 rounded-xl border border-amber-300/80 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-amber-100 text-xs font-bold text-amber-800 tabular-nums">
            {rows.length}
          </span>
          <h3 className="text-base font-semibold">
            {t("Pending purchase requests")}
          </h3>
        </div>
      </div>
      <div className="space-y-2.5">
        {rows.map((row) => {
          const meta =
            row.metadata && typeof row.metadata === "object"
              ? (row.metadata as Record<string, unknown>)
              : {};
          const kind = meta.purchaseKind;
          const ent = kind === "PLAN" ? parseEntitlements(meta.entitlements) : null;
          const credits = typeof meta.credits === "number" ? meta.credits : 0;
          const notes = typeof meta.notes === "string" ? meta.notes : null;
          const isBusy = busyId === row.id;

          return (
            <div
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-background p-3 text-sm"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="warning">{t("Pending")}</Badge>
                  {row.institution ? (
                    <Link
                      href={`/master/institutions/${row.institution.id}?tab=subscription`}
                      className="font-semibold hover:underline"
                    >
                      {row.institution.name} ({row.institution.code})
                    </Link>
                  ) : null}
                  <span className="font-semibold tabular-nums">
                    ৳{row.amountBdt.toLocaleString("en-US")}
                  </span>
                  {kind === "CREDITS" ? (
                    <span>
                      {t("{count} Pay-per-paper credits", { count: credits })}
                    </span>
                  ) : ent ? (
                    <span>
                      {ent.mode === "BUNDLE"
                        ? `${PLAN_TIER_LABEL[ent.tier ?? "STANDARD"]} · ${(ent.classGroups ?? []).map((g) => CLASS_GROUP_LABEL[g]).join(", ")}`
                        : t("Custom ({classes} classes, {subjects} subjects)", {
                            classes: ent.allowedClassIds?.length ?? 0,
                            subjects: ent.allowedSubjects?.length ?? 0,
                          })}
                      {ent.resultCardEnabled ? ` + ${t("Result Card")}` : ""}
                      {ent.attendanceEnabled ? ` + ${t("Attendance")}` : ""}
                    </span>
                  ) : null}
                </div>
                <div className="text-xs text-muted-foreground">
                  {row.transactionId
                    ? `${t("Transaction ID")}: ${row.transactionId}`
                    : t("No transaction ID")}
                  {notes ? ` · ${notes}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => handleReject(row.id)}
                >
                  <X className="size-4" />
                  {t("Reject")}
                </Button>
                <Button
                  size="sm"
                  variant="brand"
                  disabled={isBusy}
                  onClick={() => handleApprove(row.id)}
                >
                  {isBusy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Check className="size-4" />
                  )}
                  {t("Approve & activate")}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
