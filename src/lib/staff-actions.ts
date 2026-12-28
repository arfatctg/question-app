"use server";

import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import { parseAttendanceIsoDate, toIsoDateUtc } from "@/lib/attendance-queries";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import {
  STAFF_CATEGORIES,
  STAFF_STATUSES,
  type StaffCategoryValue,
  type StaffMemberItem,
  type StaffStatusValue,
} from "@/lib/staff-types";
import { requireWriteAccess } from "@/lib/subscription-access";
import { can, requireTenant } from "@/lib/tenant";

const CATEGORY_SET = new Set<string>(STAFF_CATEGORIES);
const STATUS_SET = new Set<string>(STAFF_STATUSES);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function nextEmployeeCode(institutionId: string): Promise<string> {
  const existing = await db.staffMember.findMany({
    where: { institutionId },
    select: { employeeCode: true },
  });
  const used = new Set(existing.map((r) => r.employeeCode.toUpperCase()));
  let maxNum = 0;
  for (const r of existing) {
    const m = /^STF-(\d+)$/i.exec(r.employeeCode.trim());
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(`STF-${String(candidate).padStart(3, "0")}`)) {
    candidate += 1;
  }
  return `STF-${String(candidate).padStart(3, "0")}`;
}

function serializeStaff(row: {
  id: string;
  membershipId: string | null;
  employeeCode: string;
  name: string;
  nameBn: string | null;
  category: StaffCategoryValue;
  designation: string | null;
  designationBn: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  joiningDate: Date | null;
  monthlySalary: number | null;
  status: StaffStatusValue;
  note: string | null;
  membership?: { role: { name: string } | null } | null;
}): StaffMemberItem {
  return {
    id: row.id,
    membershipId: row.membershipId,
    membershipRoleName: row.membership?.role?.name ?? null,
    employeeCode: row.employeeCode,
    name: row.name,
    nameBn: row.nameBn,
    category: row.category,
    designation: row.designation,
    designationBn: row.designationBn,
    phone: row.phone,
    email: row.email,
    address: row.address,
    joiningDate: row.joiningDate ? toIsoDateUtc(row.joiningDate) : null,
    monthlySalary: row.monthlySalary,
    status: row.status,
    note: row.note,
  };
}

export type StaffInput = {
  employeeCode?: string;
  name: string;
  nameBn?: string;
  category: StaffCategoryValue;
  designation?: string;
  designationBn?: string;
  phone?: string;
  email?: string;
  address?: string;
  joiningDate?: string;
  monthlySalary?: number | null;
  status?: StaffStatusValue;
  note?: string;
  membershipId?: string | null;
};

export async function createStaffMember(
  input: StaffInput,
): Promise<{ ok: true; staff: StaffMemberItem } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.staffManage)) {
    return { ok: false, error: t("Permission denied.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };

  const name = input.name.trim().slice(0, 120);
  if (name.length < 2) {
    return { ok: false, error: t("Enter the staff member's full name.") };
  }

  if (!CATEGORY_SET.has(input.category)) {
    return { ok: false, error: t("Choose a valid staff category.") };
  }

  const status: StaffStatusValue =
    input.status && STATUS_SET.has(input.status) ? input.status : "ACTIVE";

  const rawEmail = (input.email ?? "").trim().toLowerCase().slice(0, 160);
  if (rawEmail && !EMAIL_RE.test(rawEmail)) {
    return { ok: false, error: t("Enter a valid email address.") };
  }

  let joiningDate: Date | null = null;
  if (input.joiningDate && input.joiningDate.trim()) {
    joiningDate = parseAttendanceIsoDate(input.joiningDate.trim());
    if (!joiningDate) return { ok: false, error: t("Enter valid dates.") };
  }

  let monthlySalary: number | null = null;
  if (
    input.monthlySalary !== undefined &&
    input.monthlySalary !== null &&
    String(input.monthlySalary).trim() !== ""
  ) {
    const parsed = Math.round(Number(input.monthlySalary));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10_000_000) {
      return { ok: false, error: t("Enter a valid monthly salary.") };
    }
    monthlySalary = parsed;
  }

  let employeeCode = (input.employeeCode ?? "").trim().toUpperCase().slice(0, 32);
  if (employeeCode) {
    const duplicate = await db.staffMember.findUnique({
      where: {
        institutionId_employeeCode: {
          institutionId: tenant.institution.id,
          employeeCode,
        },
      },
      select: { id: true },
    });
    if (duplicate) {
      return {
        ok: false,
        error: t("That employee ID is already in use at this institution."),
      };
    }
  } else {
    employeeCode = await nextEmployeeCode(tenant.institution.id);
  }

  let membershipId: string | null = null;
  if (input.membershipId) {
    const mem = await db.membership.findFirst({
      where: {
        id: input.membershipId,
        institutionId: tenant.institution.id,
      },
      select: { id: true, staffProfile: { select: { id: true } } },
    });
    if (mem && !mem.staffProfile) {
      membershipId = mem.id;
    }
  } else if (rawEmail) {
    // Automatically link if an active login member with this email already exists and isn't linked yet.
    const matchingMem = await db.membership.findFirst({
      where: {
        institutionId: tenant.institution.id,
        user: { email: rawEmail },
        staffProfile: null,
      },
      select: { id: true },
    });
    if (matchingMem) membershipId = matchingMem.id;
  }

  const created = await db.staffMember.create({
    data: {
      institutionId: tenant.institution.id,
      membershipId,
      employeeCode,
      name,
      nameBn: (input.nameBn ?? "").trim().slice(0, 120) || null,
      category: input.category,
      designation: (input.designation ?? "").trim().slice(0, 120) || null,
      designationBn: (input.designationBn ?? "").trim().slice(0, 120) || null,
      phone: (input.phone ?? "").trim().slice(0, 30) || null,
      email: rawEmail || null,
      address: (input.address ?? "").trim().slice(0, 300) || null,
      joiningDate,
      monthlySalary,
      status,
      note: (input.note ?? "").trim().slice(0, 400) || null,
    },
    include: {
      membership: { select: { role: { select: { name: true } } } },
    },
  });

  await recordAudit({
    action: "staff.created",
    entityType: "StaffMember",
    entityId: created.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      employeeCode: created.employeeCode,
      name: created.name,
      category: created.category,
    },
  });

  revalidatePath("/settings/team");
  return { ok: true, staff: serializeStaff(created) };
}

export async function updateStaffMember(
  id: string,
  input: StaffInput,
): Promise<{ ok: true; staff: StaffMemberItem } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.staffManage)) {
    return { ok: false, error: t("Permission denied.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };

  const existing = await db.staffMember.findFirst({
    where: {
      id,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: { id: true, employeeCode: true, membershipId: true },
  });
  if (!existing) return { ok: false, error: t("Staff member not found.") };

  const name = input.name.trim().slice(0, 120);
  if (name.length < 2) {
    return { ok: false, error: t("Enter the staff member's full name.") };
  }
  if (!CATEGORY_SET.has(input.category)) {
    return { ok: false, error: t("Choose a valid staff category.") };
  }
  const status: StaffStatusValue =
    input.status && STATUS_SET.has(input.status) ? input.status : "ACTIVE";

  const rawEmail = (input.email ?? "").trim().toLowerCase().slice(0, 160);
  if (rawEmail && !EMAIL_RE.test(rawEmail)) {
    return { ok: false, error: t("Enter a valid email address.") };
  }

  let joiningDate: Date | null = null;
  if (input.joiningDate && input.joiningDate.trim()) {
    joiningDate = parseAttendanceIsoDate(input.joiningDate.trim());
    if (!joiningDate) return { ok: false, error: t("Enter valid dates.") };
  }

  let monthlySalary: number | null = null;
  if (
    input.monthlySalary !== undefined &&
    input.monthlySalary !== null &&
    String(input.monthlySalary).trim() !== ""
  ) {
    const parsed = Math.round(Number(input.monthlySalary));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10_000_000) {
      return { ok: false, error: t("Enter a valid monthly salary.") };
    }
    monthlySalary = parsed;
  }

  const nextCode =
    (input.employeeCode ?? "").trim().toUpperCase().slice(0, 32) ||
    existing.employeeCode;
  if (nextCode !== existing.employeeCode) {
    const dup = await db.staffMember.findUnique({
      where: {
        institutionId_employeeCode: {
          institutionId: tenant.institution.id,
          employeeCode: nextCode,
        },
      },
      select: { id: true },
    });
    if (dup && dup.id !== existing.id) {
      return {
        ok: false,
        error: t("That employee ID is already in use at this institution."),
      };
    }
  }

  const updated = await db.staffMember.update({
    where: { id: existing.id },
    data: {
      employeeCode: nextCode,
      name,
      nameBn: (input.nameBn ?? "").trim().slice(0, 120) || null,
      category: input.category,
      designation: (input.designation ?? "").trim().slice(0, 120) || null,
      designationBn: (input.designationBn ?? "").trim().slice(0, 120) || null,
      phone: (input.phone ?? "").trim().slice(0, 30) || null,
      email: rawEmail || null,
      address: (input.address ?? "").trim().slice(0, 300) || null,
      joiningDate,
      monthlySalary,
      status,
      note: (input.note ?? "").trim().slice(0, 400) || null,
    },
    include: {
      membership: { select: { role: { select: { name: true } } } },
    },
  });

  await recordAudit({
    action: "staff.updated",
    entityType: "StaffMember",
    entityId: updated.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      employeeCode: updated.employeeCode,
      name: updated.name,
      category: updated.category,
      status: updated.status,
    },
  });

  revalidatePath("/settings/team");
  return { ok: true, staff: serializeStaff(updated) };
}

export async function deleteStaffMember(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.staffManage)) {
    return { ok: false, error: t("Permission denied.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };

  const existing = await db.staffMember.findFirst({
    where: {
      id,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: { id: true, name: true, employeeCode: true },
  });
  if (!existing) return { ok: false, error: t("Staff member not found.") };

  await db.staffMember.update({
    where: { id: existing.id },
    data: {
      deletedAt: new Date(),
      status: "INACTIVE",
      membershipId: null,
    },
  });

  await recordAudit({
    action: "staff.deleted",
    entityType: "StaffMember",
    entityId: existing.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { name: existing.name, employeeCode: existing.employeeCode },
  });

  revalidatePath("/settings/team");
  return { ok: true };
}

export async function toggleMemberStaffAttendance(input: {
  membershipId: string;
  enabled: boolean;
}): Promise<{ ok: true; enabled: boolean } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.staffManage)) {
    return { ok: false, error: t("Permission denied.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };

  const existing = await db.membership.findFirst({
    where: {
      id: input.membershipId,
      institutionId: tenant.institution.id,
    },
    select: { id: true, userId: true, role: { select: { key: true } } },
  });
  if (!existing) {
    return { ok: false, error: t("That staff member is unavailable.") };
  }
  if (existing.role?.key === "school_admin") {
    return { ok: true, enabled: true };
  }

  const enabled = Boolean(input.enabled);
  await db.membership.update({
    where: { id: existing.id },
    data: { canManageStaffAttendance: enabled },
  });

  await recordAudit({
    action: "staff.attendance_permission_updated",
    entityType: "Membership",
    entityId: existing.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { userId: existing.userId, canManageStaffAttendance: enabled },
  });

  revalidatePath("/settings/team");
  revalidatePath("/attendance");
  return { ok: true, enabled };
}
