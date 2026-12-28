"use client";

import * as React from "react";
import { ClipboardCheck, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/i18n/client";
import { toggleMemberStaffAttendance } from "@/lib/staff-actions";
import { cn } from "@/lib/utils";

export function MemberStaffAttendanceToggle({
  membershipId,
  memberName,
  isAdmin,
  initialEnabled,
}: {
  membershipId: string;
  memberName: string;
  isAdmin: boolean;
  initialEnabled: boolean;
}) {
  const t = useT();
  const [enabled, setEnabled] = React.useState(initialEnabled);
  const [pending, setPending] = React.useState(false);

  if (isAdmin) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700">
        <ShieldCheck className="size-3" />
        {t("All (Admin)")}
      </span>
    );
  }

  async function handleToggle() {
    if (pending) return;
    const next = !enabled;
    setEnabled(next);
    setPending(true);
    try {
      const res = await toggleMemberStaffAttendance({
        membershipId,
        enabled: next,
      });
      if (!res.ok) {
        setEnabled(!next);
        toast.error(res.error);
        return;
      }
      setEnabled(res.enabled);
      toast.success(
        res.enabled
          ? t("Staff Attendance enabled for {name}.", { name: memberName })
          : t("Staff Attendance removed from {name}.", { name: memberName }),
      );
    } catch {
      setEnabled(!next);
      toast.error(t("Something went wrong."));
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      disabled={pending}
      onClick={handleToggle}
      title={t("Allow {name} to manage Staff Attendance", { name: memberName })}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition",
        enabled
          ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/80"
          : "border-border bg-surface/60 text-muted-foreground hover:bg-surface hover:text-foreground",
      )}
    >
      {pending ? (
        <Loader2 className="size-3 animate-spin" />
      ) : (
        <ClipboardCheck className="size-3" />
      )}
      <span>{t("Staff Attendance")}</span>
      <span
        className={cn(
          "ml-0.5 inline-flex h-3.5 w-6 items-center rounded-full p-0.5 transition-colors",
          enabled ? "bg-emerald-600" : "bg-muted-foreground/30",
        )}
      >
        <span
          className={cn(
            "size-2.5 rounded-full bg-white shadow-2xs transition-transform",
            enabled ? "translate-x-2.5" : "translate-x-0",
          )}
        />
      </span>
    </button>
  );
}
