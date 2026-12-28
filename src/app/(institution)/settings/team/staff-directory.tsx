"use client";

import * as React from "react";
import {
  Briefcase,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocale, useT } from "@/i18n/client";
import { inviteStaff } from "@/lib/auth-actions";
import { emptyActionState } from "@/lib/form-state";
import {
  createStaffMember,
  deleteStaffMember,
  updateStaffMember,
} from "@/lib/staff-actions";
import {
  STAFF_CATEGORIES,
  STAFF_CATEGORY_META,
  STAFF_STATUSES,
  type StaffCategoryValue,
  type StaffMemberItem,
  type StaffStatusValue,
} from "@/lib/staff-types";
import { cn } from "@/lib/utils";

type RoleOption = { key: string; name: string };

const AVATAR_TONES = [
  "bg-emerald-100/90 text-emerald-800",
  "bg-indigo-100/90 text-indigo-800",
  "bg-amber-100/90 text-amber-800",
  "bg-sky-100/90 text-sky-800",
  "bg-rose-100/90 text-rose-800",
  "bg-teal-100/90 text-teal-800",
] as const;

function avatarTone(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export function StaffDirectory({
  initialStaff,
  roles,
}: {
  initialStaff: StaffMemberItem[];
  roles: RoleOption[];
}) {
  const t = useT();
  const locale = useLocale();
  const isBn = locale === "bn";

  const [staff, setStaff] = React.useState<StaffMemberItem[]>(initialStaff);
  const [query, setQuery] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("ALL");
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [lastInviteLink, setLastInviteLink] = React.useState<{
    email: string;
    url: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = React.useState(false);

  React.useEffect(() => {
    setStaff(initialStaff);
  }, [initialStaff]);

  const countsByCategory = React.useMemo(() => {
    const map = new Map<StaffCategoryValue, number>();
    for (const s of staff) {
      map.set(s.category, (map.get(s.category) ?? 0) + 1);
    }
    return map;
  }, [staff]);

  const activeCount = React.useMemo(
    () => staff.filter((s) => s.status === "ACTIVE").length,
    [staff],
  );
  const loginCount = React.useMemo(
    () => staff.filter((s) => Boolean(s.membershipId)).length,
    [staff],
  );
  const monthlyPayroll = React.useMemo(
    () =>
      staff
        .filter((s) => s.status === "ACTIVE" && s.monthlySalary != null)
        .reduce((sum, s) => sum + (s.monthlySalary ?? 0), 0),
    [staff],
  );

  const visible = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return staff.filter((item) => {
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) {
        return false;
      }
      if (statusFilter !== "ALL" && item.status !== statusFilter) {
        return false;
      }
      if (!needle) return true;
      return [
        item.employeeCode,
        item.name,
        item.nameBn ?? "",
        item.designation ?? "",
        item.designationBn ?? "",
        item.phone ?? "",
        item.email ?? "",
      ].some((v) => v.toLowerCase().includes(needle));
    });
  }, [staff, query, categoryFilter, statusFilter]);

  async function handleDelete(item: StaffMemberItem) {
    if (deletingId) return;
    if (
      !window.confirm(
        t("Remove {name} from the staff directory?", { name: item.name }),
      )
    ) {
      return;
    }
    setDeletingId(item.id);
    try {
      const res = await deleteStaffMember(item.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setStaff((prev) => prev.filter((s) => s.id !== item.id));
      toast.success(t("Staff member removed."));
    } catch {
      toast.error(t("Something went wrong."));
    } finally {
      setDeletingId(null);
    }
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      toast.success(t("Invitation link copied."));
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error(t("Could not copy the link. Select it and copy manually."));
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-card bg-card p-4 sm:p-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white shadow-2xs">
            <Briefcase className="size-4 text-brand" />
          </span>
          <div>
            <h2 className="text-lg font-semibold">
              {t("Staff Directory (All Teachers & Support Staff)")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t(
                "Add teachers, office staff, peons, security guards, cleaners, and drivers for attendance and accounts. Email & login are optional.",
              )}
            </p>
          </div>
        </div>

        <StaffFormDialog
          mode="create"
          roles={roles}
          onSaved={(created, invite) => {
            setStaff((prev) => [...prev, created]);
            if (invite) setLastInviteLink(invite);
          }}
          trigger={
            <Button variant="brand" size="sm" className="rounded-xl">
              <Plus className="size-4" />
              {t("Add staff member")}
            </Button>
          }
        />
      </div>

      {/* Quick Summary Pills */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-white px-3 py-1 font-semibold text-foreground tabular-nums">
          <Users className="size-3.5 text-brand" />
          {t("{count} total staff", { count: staff.length })}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-white px-3 py-1 font-medium text-emerald-700 tabular-nums">
          <UserCheck className="size-3.5" />
          {t("{count} active", { count: activeCount })}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-white px-3 py-1 font-medium text-muted-foreground tabular-nums">
          <KeyRound className="size-3.5" />
          {t("{count} with portal login", { count: loginCount })}
        </span>
        {monthlyPayroll > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-white px-3 py-1 font-medium text-muted-foreground tabular-nums">
            {t("Monthly payroll")}: ৳{monthlyPayroll.toLocaleString("en-US")}
          </span>
        ) : null}
      </div>

      {/* Newly generated invite banner (if user opted to also invite on create) */}
      {lastInviteLink ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-brand/25 bg-brand-50/70 px-4 py-3 text-sm text-brand-900">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">
              {t("Login invitation created for {email}", {
                email: lastInviteLink.email,
              })}
            </span>
            <button
              type="button"
              onClick={() => setLastInviteLink(null)}
              aria-label={t("Close")}
              className="rounded-full p-1 text-brand-800/70 hover:text-brand-950"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 truncate rounded-xl bg-white px-3 py-1.5 text-xs">
              {lastInviteLink.url}
            </code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="bg-white"
              onClick={() => copyUrl(lastInviteLink.url)}
            >
              {copiedLink ? <Check /> : <Copy />}
              {copiedLink ? t("Copied") : t("Copy link")}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Search & Filters */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search by name, ID, designation, or phone…")}
            className="h-9 rounded-xl bg-white pr-8 pl-9 text-sm"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("Clear")}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-9 w-48 rounded-xl bg-white text-xs font-medium">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">
                {t("All categories")} ({staff.length})
              </SelectItem>
              {STAFF_CATEGORIES.map((cat) => {
                const meta = STAFF_CATEGORY_META[cat];
                const cnt = countsByCategory.get(cat) ?? 0;
                return (
                  <SelectItem key={cat} value={cat}>
                    {isBn ? meta.labelBn : meta.labelEn} ({cnt})
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-36 rounded-xl bg-white text-xs font-medium">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">{t("All statuses")}</SelectItem>
              <SelectItem value="ACTIVE">{t("Active")}</SelectItem>
              <SelectItem value="ON_LEAVE">{t("On leave")}</SelectItem>
              <SelectItem value="INACTIVE">{t("Inactive")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Staff Table */}
      {staff.length === 0 ? (
        <EmptyState
          icon={Users}
          title={t("No staff members added yet")}
          description={t(
            "Add teachers, office staff, peons, security guards, and other staff members here.",
          )}
          className="bg-white"
        />
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-border/70 bg-white py-10 text-center text-sm text-muted-foreground">
          {t("No staff match your search or filters.")}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-white">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("Staff member")}</TableHead>
                <TableHead>{t("Category")}</TableHead>
                <TableHead>{t("Contact & Access")}</TableHead>
                <TableHead>{t("Salary")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead className="text-right">{t("Action")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((item) => {
                const catMeta = STAFF_CATEGORY_META[item.category];
                const primaryName = isBn ? item.nameBn || item.name : item.name;
                const secondaryName = isBn
                  ? item.nameBn
                    ? item.name
                    : null
                  : item.nameBn || null;
                const designationText = isBn
                  ? item.designationBn || item.designation
                  : item.designation || item.designationBn;

                return (
                  <TableRow key={item.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div
                          className={cn(
                            "flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold select-none",
                            avatarTone(item.id),
                          )}
                          aria-hidden="true"
                        >
                          {initialsOf(item.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-semibold text-foreground">
                              {primaryName}
                            </span>
                            <span className="rounded-md bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                              {item.employeeCode}
                            </span>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {[secondaryName, designationText]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </p>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell>
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                          catMeta.badgeClass,
                        )}
                      >
                        {isBn ? catMeta.labelBn : catMeta.labelEn}
                      </span>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-col gap-0.5 text-xs">
                        {item.phone ? (
                          <span className="inline-flex items-center gap-1 text-foreground tabular-nums">
                            <Phone className="size-3 text-muted-foreground" />
                            {item.phone}
                          </span>
                        ) : null}
                        {item.email ? (
                          <span className="inline-flex items-center gap-1 text-muted-foreground">
                            <Mail className="size-3" />
                            {item.email}
                          </span>
                        ) : null}
                        <div className="pt-0.5">
                          {item.membershipId ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                              <KeyRound className="size-2.5" />
                              {t("Portal login")}
                              {item.membershipRoleName
                                ? ` · ${item.membershipRoleName}`
                                : ""}
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {t("No login required")}
                            </span>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="text-sm font-medium tabular-nums">
                      {item.monthlySalary != null
                        ? `৳${item.monthlySalary.toLocaleString("en-US")}`
                        : "—"}
                    </TableCell>

                    <TableCell>
                      <Badge
                        variant={
                          item.status === "ACTIVE"
                            ? "success"
                            : item.status === "ON_LEAVE"
                              ? "warning"
                              : "muted"
                        }
                      >
                        {item.status === "ACTIVE"
                          ? t("Active")
                          : item.status === "ON_LEAVE"
                            ? t("On leave")
                            : t("Inactive")}
                      </Badge>
                    </TableCell>

                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <StaffFormDialog
                          mode="edit"
                          staff={item}
                          roles={roles}
                          onSaved={(updated) =>
                            setStaff((prev) =>
                              prev.map((s) =>
                                s.id === updated.id ? updated : s,
                              ),
                            )
                          }
                          trigger={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title={t("Edit")}
                              aria-label={`${t("Edit")}: ${item.name}`}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                          }
                        />
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={deletingId === item.id}
                          onClick={() => handleDelete(item)}
                          title={t("Delete")}
                          aria-label={`${t("Delete")}: ${item.name}`}
                        >
                          {deletingId === item.id ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="size-3.5 text-destructive" />
                          )}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function StaffFormDialog({
  mode,
  staff,
  roles,
  trigger,
  onSaved,
}: {
  mode: "create" | "edit";
  staff?: StaffMemberItem;
  roles: RoleOption[];
  trigger: React.ReactNode;
  onSaved: (
    item: StaffMemberItem,
    invite?: { email: string; url: string },
  ) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const isBn = locale === "bn";

  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(staff?.name ?? "");
  const [nameBn, setNameBn] = React.useState(staff?.nameBn ?? "");
  const [category, setCategory] = React.useState<StaffCategoryValue>(
    staff?.category ?? "PEON",
  );
  const [employeeCode, setEmployeeCode] = React.useState(
    staff?.employeeCode ?? "",
  );
  const [designation, setDesignation] = React.useState(
    staff?.designation ?? "",
  );
  const [designationBn, setDesignationBn] = React.useState(
    staff?.designationBn ?? "",
  );
  const [phone, setPhone] = React.useState(staff?.phone ?? "");
  const [email, setEmail] = React.useState(staff?.email ?? "");
  const [joiningDate, setJoiningDate] = React.useState(
    staff?.joiningDate ?? "",
  );
  const [monthlySalary, setMonthlySalary] = React.useState(
    staff?.monthlySalary != null ? String(staff.monthlySalary) : "",
  );
  const [status, setStatus] = React.useState<StaffStatusValue>(
    staff?.status ?? "ACTIVE",
  );
  const [address, setAddress] = React.useState(staff?.address ?? "");
  const [note, setNote] = React.useState(staff?.note ?? "");
  const [sendLoginInvite, setSendLoginInvite] = React.useState(false);
  const [inviteRoleKey, setInviteRoleKey] = React.useState("teacher");
  const [saving, setSaving] = React.useState(false);

  function resetForm() {
    setName(staff?.name ?? "");
    setNameBn(staff?.nameBn ?? "");
    setCategory(staff?.category ?? "PEON");
    setEmployeeCode(staff?.employeeCode ?? "");
    setDesignation(staff?.designation ?? "");
    setDesignationBn(staff?.designationBn ?? "");
    setPhone(staff?.phone ?? "");
    setEmail(staff?.email ?? "");
    setJoiningDate(staff?.joiningDate ?? "");
    setMonthlySalary(
      staff?.monthlySalary != null ? String(staff.monthlySalary) : "",
    );
    setStatus(staff?.status ?? "ACTIVE");
    setAddress(staff?.address ?? "");
    setNote(staff?.note ?? "");
    setSendLoginInvite(false);
    setInviteRoleKey("teacher");
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload = {
        name,
        nameBn,
        category,
        employeeCode,
        designation,
        designationBn,
        phone,
        email,
        joiningDate,
        monthlySalary: monthlySalary.trim()
          ? Number.parseInt(monthlySalary, 10)
          : null,
        status,
        address,
        note,
      };
      const res =
        mode === "create"
          ? await createStaffMember(payload)
          : await updateStaffMember(staff!.id, payload);

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      let inviteResult: { email: string; url: string } | undefined;
      if (mode === "create" && sendLoginInvite && email.trim()) {
        const fd = new FormData();
        fd.set("email", email.trim());
        fd.set("roleKey", inviteRoleKey);
        const inv = await inviteStaff(emptyActionState, fd);
        if (inv.error) {
          toast.warning(
            t("Staff saved, but login invitation failed: {error}", {
              error: inv.error,
            }),
          );
        } else {
          if (inv.inviteUrl) {
            inviteResult = { email: email.trim(), url: inv.inviteUrl };
          }
          toast.success(t("Staff member added and invitation sent."));
        }
      } else {
        toast.success(
          mode === "create"
            ? t("Staff member added.")
            : t("Staff member updated."),
        );
      }

      onSaved(res.staff, inviteResult);
      setOpen(false);
    } catch {
      toast.error(t("Something went wrong."));
    } finally {
      setSaving(false);
    }
  }

  const catMeta = STAFF_CATEGORY_META[category];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) resetForm();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="flex max-h-[92vh] max-w-2xl flex-col gap-0 overflow-hidden rounded-3xl p-0">
        <DialogHeader className="shrink-0 gap-1 border-b border-border px-6 py-4 pr-14">
          <DialogTitle className="text-lg font-bold">
            {mode === "create"
              ? t("Add staff member")
              : t("Edit staff member")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "Email is optional. Staff without portal login are included in attendance and salary records.",
            )}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="staff-name">{t("Full name")} *</Label>
                <Input
                  id="staff-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("e.g. Abdul Karim")}
                  required
                  maxLength={120}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-name-bn">
                  {t("Full name in Bangla (optional)")}
                </Label>
                <Input
                  id="staff-name-bn"
                  value={nameBn}
                  onChange={(e) => setNameBn(e.target.value)}
                  placeholder={t("e.g. আব্দুল করিম")}
                  maxLength={120}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-category">{t("Staff category")} *</Label>
                <Select
                  value={category}
                  onValueChange={(v) => setCategory(v as StaffCategoryValue)}
                >
                  <SelectTrigger id="staff-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STAFF_CATEGORIES.map((cat) => {
                      const m = STAFF_CATEGORY_META[cat];
                      return (
                        <SelectItem key={cat} value={cat}>
                          {isBn ? m.labelBn : m.labelEn}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-code">
                  {t("Employee ID (optional)")}
                </Label>
                <Input
                  id="staff-code"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value)}
                  placeholder={t("Auto-generated (e.g. STF-001)")}
                  maxLength={32}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-designation">
                  {t("Designation (optional)")}
                </Label>
                <Input
                  id="staff-designation"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  placeholder={catMeta.defaultDesignationEn}
                  maxLength={120}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-designation-bn">
                  {t("Designation in Bangla (optional)")}
                </Label>
                <Input
                  id="staff-designation-bn"
                  value={designationBn}
                  onChange={(e) => setDesignationBn(e.target.value)}
                  placeholder={catMeta.defaultDesignationBn}
                  maxLength={120}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-phone">{t("Phone (optional)")}</Label>
                <Input
                  id="staff-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="017XX-XXXXXX"
                  maxLength={30}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-email">{t("Email (optional)")}</Label>
                <Input
                  id="staff-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (!e.target.value.trim()) setSendLoginInvite(false);
                  }}
                  placeholder={t("Leave blank if no email")}
                  maxLength={160}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-salary">
                  {t("Monthly salary (৳ BDT, optional)")}
                </Label>
                <Input
                  id="staff-salary"
                  type="number"
                  min={0}
                  step={100}
                  value={monthlySalary}
                  onChange={(e) => setMonthlySalary(e.target.value)}
                  placeholder="12000"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-joining">
                  {t("Joining date (optional)")}
                </Label>
                <Input
                  id="staff-joining"
                  type="date"
                  value={joiningDate}
                  onChange={(e) => setJoiningDate(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-status">{t("Status")}</Label>
                <Select
                  value={status}
                  onValueChange={(v) => setStatus(v as StaffStatusValue)}
                >
                  <SelectTrigger id="staff-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STAFF_STATUSES.map((st) => (
                      <SelectItem key={st} value={st}>
                        {st === "ACTIVE"
                          ? t("Active")
                          : st === "ON_LEAVE"
                            ? t("On leave")
                            : t("Inactive")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="staff-address">
                  {t("Address (optional)")}
                </Label>
                <Input
                  id="staff-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={t("Street, area, district")}
                  maxLength={300}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="staff-note">{t("Note (optional)")}</Label>
                <Input
                  id="staff-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("Shift, duty hours, or remarks")}
                  maxLength={400}
                />
              </div>
            </div>

            {/* Optional Portal Login Invite on Create */}
            {mode === "create" ? (
              <div className="space-y-3 rounded-2xl border border-border/80 bg-surface/50 p-3.5">
                <label
                  className={cn(
                    "flex items-start gap-2.5 text-sm",
                    email.trim()
                      ? "cursor-pointer"
                      : "cursor-not-allowed opacity-60",
                  )}
                >
                  <Checkbox
                    checked={sendLoginInvite}
                    disabled={!email.trim()}
                    onCheckedChange={(v) => setSendLoginInvite(v === true)}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-semibold text-foreground">
                      {t("Also send portal login invitation")}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {email.trim()
                        ? t(
                            "Send an invite link to {email} so they can sign in to the app.",
                            { email: email.trim() },
                          )
                        : t(
                            "Enter an email address above if this staff member needs to log in.",
                          )}
                    </div>
                  </div>
                </label>

                {sendLoginInvite && email.trim() ? (
                  <div className="flex items-center gap-3 pl-6">
                    <Label
                      htmlFor="staff-invite-role"
                      className="text-xs font-semibold"
                    >
                      {t("Login role")}
                    </Label>
                    <Select
                      value={inviteRoleKey}
                      onValueChange={setInviteRoleKey}
                    >
                      <SelectTrigger
                        id="staff-invite-role"
                        className="h-8 w-44 rounded-lg bg-white text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {roles.map((r) => (
                          <SelectItem key={r.key} value={r.key}>
                            {r.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-border bg-surface/50 px-6 py-3.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
            >
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              variant="brand"
              size="sm"
              disabled={saving || !name.trim()}
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {saving
                ? t("Saving…")
                : mode === "create"
                  ? t("Add staff member")
                  : t("Save changes")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
