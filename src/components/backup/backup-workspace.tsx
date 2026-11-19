"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Download, LoaderCircle, TriangleAlert } from "lucide-react";

import { CategoryPicker, type CategoryChoice } from "@/components/backup/category-picker";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/i18n/client";
import { startBackup } from "@/lib/backup-actions";
import type { BackupCategoryKey, TransferScope } from "@/lib/backup/types";
import { emptyActionState } from "@/lib/form-state";

type Tab = "backup" | "restore" | "history";

const TABS: { key: Tab; label: string }[] = [
  { key: "backup", label: "Backup" },
  { key: "restore", label: "Restore" },
  { key: "history", label: "History" },
];

type BackupWorkspaceProps = {
  scope: TransferScope;
  choices: CategoryChoice[];
  restore: ReactNode;
  history: ReactNode;
};

export function BackupWorkspace({
  scope,
  choices,
  restore,
  history,
}: BackupWorkspaceProps) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("backup");
  const [state, formAction, pending] = useActionState(startBackup, emptyActionState);
  const [picked, setPicked] = useState<BackupCategoryKey[]>([]);

  return (
    <div className="flex flex-col gap-5">
      <div
        role="tablist"
        aria-label={t("Backup and restore")}
        className="flex w-fit flex-wrap items-center gap-1 rounded-full bg-surface p-1"
      >
        {TABS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            role="tab"
            aria-selected={tab === entry.key}
            onClick={() => setTab(entry.key)}
            className={
              tab === entry.key
                ? "flex items-center gap-2 rounded-full bg-white px-5 py-2 text-sm font-medium text-foreground shadow-sm transition"
                : "flex items-center gap-2 rounded-full px-5 py-2 text-sm text-muted-foreground transition hover:text-foreground"
            }
          >
            {t.text(entry.label)}
          </button>
        ))}
      </div>

      <div role="tabpanel" hidden={tab !== "backup"}>
        <Card className="flex flex-col gap-5 p-5">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              {t("Back up your data")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t(
                "Choose what to include. The backup is one file you can keep, move to another server, or restore here later.",
              )}
            </p>
          </div>

          <form action={formAction} className="flex flex-col gap-5">
            <input type="hidden" name="scope" value={scope} />
            {picked.map((key) => (
              <input key={key} type="hidden" name="category" value={key} />
            ))}

            <CategoryPicker
              choices={choices}
              value={picked}
              onChange={setPicked}
              disabled={pending}
            />

            {state.error ? (
              <p className="flex items-start gap-2 rounded-2xl bg-[#f7e7e7] px-4 py-3 text-sm text-[#650707]">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span>{t.text(state.error)}</span>
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                variant="brand"
                disabled={pending || picked.length === 0}
              >
                {pending ? (
                  <>
                    <LoaderCircle className="animate-spin" />
                    {t("Starting…")}
                  </>
                ) : (
                  <>
                    <Download />
                    {t("Start backup")}
                  </>
                )}
              </Button>
              <span className="text-xs text-muted-foreground">
                {picked.length === 0
                  ? t("Tick at least one category.")
                  : t.plural(picked.length, {
                      one: "{count} category selected.",
                      other: "{count} categories selected.",
                    })}
              </span>
            </div>
          </form>

          <p className="text-xs text-muted-foreground">
            {t(
              "Billing, invoices, usage counts, the audit log and AI job history are never included, and the newest few backups are kept automatically.",
            )}
          </p>
        </Card>
      </div>

      <div role="tabpanel" hidden={tab !== "restore"}>
        {restore}
      </div>

      <div role="tabpanel" hidden={tab !== "history"}>
        {history}
      </div>
    </div>
  );
}
