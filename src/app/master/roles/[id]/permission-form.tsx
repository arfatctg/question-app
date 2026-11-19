"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/i18n/client";
import { emptyActionState } from "@/lib/form-state";
import { saveRolePermissions } from "@/lib/master-actions";

export type PermissionGroup = {
  group: string;
  permissions: { key: string; name: string; description: string | null }[];
};

export function PermissionForm({
  roleId,
  groups,
  saved,
}: {
  roleId: string;
  groups: PermissionGroup[];
  saved: Record<string, boolean>;
}) {
  const t = useT();
  const [state, formAction, pending] = React.useActionState(
    saveRolePermissions,
    emptyActionState,
  );
  const [granted, setGranted] = React.useState<Record<string, boolean>>(saved);

  React.useEffect(() => {
    if (state.error) toast.error(t.text(state.error));
    else if (state.success) toast.success(t.text(state.success));
  }, [state, t]);

  const total = groups.reduce((sum, group) => sum + group.permissions.length, 0);
  const count = Object.values(granted).filter(Boolean).length;

  const setPermission = (key: string, value: boolean) =>
    setGranted((current) => ({ ...current, [key]: value }));

  const setGroup = (group: PermissionGroup, value: boolean) =>
    setGranted((current) => {
      const next = { ...current };
      for (const permission of group.permissions) next[permission.key] = value;
      return next;
    });

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="roleId" value={roleId} />

      {groups.map((group) => {
        const groupGranted = group.permissions.filter(
          (permission) => granted[permission.key],
        ).length;
        return (
          <Card key={group.group} className="gap-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="text-lg font-medium">{group.group}</h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {groupGranted}/{group.permissions.length}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setGroup(group, true)}
                  disabled={groupGranted === group.permissions.length}
                >
                  {t("Grant all")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setGroup(group, false)}
                  disabled={groupGranted === 0}
                >
                  {t("Clear")}
                </Button>
              </div>
            </div>

            <ul className="flex flex-col divide-y divide-border/60">
              {group.permissions.map((permission) => {
                const on = Boolean(granted[permission.key]);
                return (
                  <li
                    key={permission.key}
                    className="flex items-start justify-between gap-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{permission.name}</p>
                      {permission.description ? (
                        <p className="text-xs text-muted-foreground">
                          {permission.description}
                        </p>
                      ) : null}
                      <p className="font-mono text-[11px] text-muted-foreground/70">
                        {permission.key}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <input
                        type="radio"
                        className="sr-only"
                        aria-label={t("Deny {name}", { name: permission.name })}
                        name={`perm:${permission.key}`}
                        value=""
                        checked={!on}
                        onChange={() => setPermission(permission.key, false)}
                      />
                      <input
                        type="radio"
                        className="sr-only"
                        aria-label={t("Grant {name}", { name: permission.name })}
                        name={`perm:${permission.key}`}
                        value="ALL"
                        checked={on}
                        onChange={() => setPermission(permission.key, true)}
                      />
                      <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        aria-label={t("{name} access", { name: permission.name })}
                        onClick={() => setPermission(permission.key, !on)}
                        className={
                          "relative h-6 w-11 rounded-full transition " +
                          (on ? "bg-brand" : "bg-border")
                        }
                      >
                        <span
                          className={
                            "absolute top-1 left-1 size-4 rounded-full bg-white shadow-sm transition " +
                            (on ? "translate-x-5" : "")
                          }
                        />
                      </button>
                      <span className="w-12 text-xs text-muted-foreground">
                        {on ? t("Granted") : t("Off")}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}

      <div className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-white/90 p-3 shadow-soft backdrop-blur">
        <p className="text-sm text-muted-foreground tabular-nums">
          {t("{count} of {total} permissions granted", { count, total })}
        </p>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending ? t("Saving…") : t("Save permissions")}
        </Button>
      </div>
    </form>
  );
}
