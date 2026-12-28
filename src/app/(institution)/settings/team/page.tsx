import type { Metadata } from "next";
import Link from "next/link";
import { Settings2, Users } from "lucide-react";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { toIsoDateUtc } from "@/lib/attendance-queries";
import { revokeInvitation } from "@/lib/auth-actions";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import type { StaffMemberItem } from "@/lib/staff-types";
import { classSubjectPairs } from "@/lib/taxonomy-alias";
import { requirePermission, requireTenant } from "@/lib/tenant";
import { AssignMemberDialog } from "./assign-member-dialog";
import { InviteStaffForm } from "./invite-form";
import { MemberStaffAttendanceToggle } from "./member-permission-toggle";
import { StaffDirectory } from "./staff-directory";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Team") };
}

export default async function TeamPage() {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  requirePermission(tenant, PERMISSIONS.staffManage);

  const [staffRows, members, invitations, roles, classes, subjects, pairs] =
    await Promise.all([
      db.staffMember.findMany({
        where: { institutionId: tenant.institution.id, deletedAt: null },
        orderBy: [{ employeeCode: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          membershipId: true,
          employeeCode: true,
          name: true,
          nameBn: true,
          category: true,
          designation: true,
          designationBn: true,
          phone: true,
          email: true,
          address: true,
          joiningDate: true,
          monthlySalary: true,
          status: true,
          note: true,
          membership: { select: { role: { select: { name: true } } } },
        },
      }),
      db.membership.findMany({
        where: { institutionId: tenant.institution.id },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          status: true,
          title: true,
          canManageStaffAttendance: true,
          createdAt: true,
          user: {
            select: { name: true, email: true, lastLoginAt: true },
          },
          role: { select: { key: true, name: true } },
          teachingAssignments: {
            orderBy: [{ class: { level: "asc" } }, { subject: { name: "asc" } }],
            select: {
              classId: true,
              subjectId: true,
              class: { select: { name: true } },
              subject: { select: { name: true } },
            },
          },
        },
      }),
      db.invitation.findMany({
        where: {
          institutionId: tenant.institution.id,
          acceptedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          email: true,
          expiresAt: true,
          role: { select: { name: true } },
        },
      }),
      db.role.findMany({
        where: {
          institutionId: null,
          key: { in: ["school_admin", "teacher"] },
        },
        orderBy: { name: "asc" },
        select: { key: true, name: true },
      }),
      db.class.findMany({
        where: { isActive: true },
        orderBy: [{ level: "asc" }, { name: "asc" }],
        select: { id: true, name: true },
      }),
      db.subject.findMany({
        where: { isActive: true },
        orderBy: [{ order: "asc" }, { name: "asc" }],
        select: { id: true, name: true },
      }),
      classSubjectPairs(),
    ]);

  const initialStaff: StaffMemberItem[] = staffRows.map((row) => ({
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
  }));

  return (
    <div className="flex flex-col gap-5">
      <BackLink href="/settings">{t("Setting")}</BackLink>

      <PageHeader
        title={t("Team & Staff")}
        description={t(
          "Manage all teachers, office staff, peons, security guards, and portal logins for {institution}.",
          { institution: tenant.institution.name },
        )}
      />

      <StaffDirectory initialStaff={initialStaff} roles={roles} />

      <InviteStaffForm roles={roles} />

      <div className="rounded-card bg-card p-2">
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <div>
            <h2 className="text-lg font-semibold">{t("Portal Login Members")}</h2>
            <p className="text-xs text-muted-foreground">
              {t(
                "Staff with sign-in access and teaching class/subject assignments.",
              )}
            </p>
          </div>
          <span className="text-sm text-muted-foreground">
            {t.plural(members.length, {
              one: "{count} person",
              other: "{count} people",
            })}
          </span>
        </div>
        {members.length === 0 ? (
          <EmptyState
            icon={Users}
            title={t("No members yet")}
            description={t("Invite an admin or teacher to give them access.")}
            className="m-3"
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("Name")}</TableHead>
                <TableHead>{t("Role")}</TableHead>
                <TableHead>{t("Classes & subjects")}</TableHead>
                <TableHead>{t("Permissions")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead>{t("Last sign-in")}</TableHead>
                <TableHead className="text-right">{t("Action")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => {
                const shown = member.teachingAssignments.slice(0, 3);
                const extra = member.teachingAssignments.length - shown.length;
                return (
                  <TableRow key={member.id}>
                    <TableCell>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {member.user.name ?? member.user.email}
                          {member.title ? (
                            <span className="font-normal text-muted-foreground">
                              {" "}
                              · {member.title}
                            </span>
                          ) : null}
                        </p>
                        <p className="truncate text-xs">{member.user.email}</p>
                      </div>
                    </TableCell>
                    <TableCell>{member.role?.name ?? t("No role")}</TableCell>
                    <TableCell>
                      {member.teachingAssignments.length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          {t("None")}
                        </span>
                      ) : (
                        <div className="flex max-w-64 flex-wrap gap-1">
                          {shown.map((assignment) => (
                            <span
                              key={`${assignment.classId}:${assignment.subjectId}`}
                              className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-muted-foreground"
                            >
                              {assignment.class.name} ·{" "}
                              {assignment.subject.name}
                            </span>
                          ))}
                          {extra > 0 ? (
                            <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-muted-foreground tabular-nums">
                              {t("+{count} more", { count: extra })}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <MemberStaffAttendanceToggle
                        membershipId={member.id}
                        memberName={member.user.name ?? member.user.email}
                        isAdmin={member.role?.key === "school_admin"}
                        initialEnabled={member.canManageStaffAttendance}
                      />
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          member.status === "ACTIVE" ? "success" : "warning"
                        }
                      >
                        {member.status === "ACTIVE"
                          ? t("Active")
                          : member.status === "INVITED"
                            ? t("Invited")
                            : t("Suspended")}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {member.user.lastLoginAt
                        ? formatDate(locale, member.user.lastLoginAt)
                        : t("Never")}
                    </TableCell>
                    <TableCell className="text-right">
                      <AssignMemberDialog
                        membershipId={member.id}
                        memberName={member.user.name ?? member.user.email}
                        classes={classes}
                        subjects={subjects}
                        pairs={pairs}
                        initial={member.teachingAssignments.map(
                          (assignment) => ({
                            classId: assignment.classId,
                            subjectId: assignment.subjectId,
                          }),
                        )}
                        trigger={
                          <button
                            type="button"
                            aria-label={t(
                              "Assign classes and subjects to {name}",
                              {
                                name: member.user.name ?? member.user.email,
                              },
                            )}
                            className="inline-flex size-8 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-surface hover:text-foreground"
                          >
                            <Settings2 className="size-4" />
                          </button>
                        }
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="rounded-card bg-card p-2">
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 className="text-lg font-semibold">
            {t("Pending invitations")}
          </h2>
          <span className="text-sm text-muted-foreground">
            {invitations.length}
          </span>
        </div>
        {invitations.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted-foreground">
            {t(
              "No pending invitations. Invited people appear here until they join or the link expires.",
            )}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("Email")}</TableHead>
                <TableHead>{t("Role")}</TableHead>
                <TableHead>{t("Expires")}</TableHead>
                <TableHead className="text-right">{t("Action")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invitations.map((invitation) => (
                <TableRow key={invitation.id}>
                  <TableCell className="text-foreground">
                    {invitation.email}
                  </TableCell>
                  <TableCell>
                    {invitation.role?.name ?? t("No role")}
                  </TableCell>
                  <TableCell>
                    {formatDate(locale, invitation.expiresAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <form
                      action={revokeInvitation.bind(null, invitation.id)}
                      className="inline"
                    >
                      <button
                        type="submit"
                        className="text-sm font-medium text-destructive underline-offset-4 hover:underline"
                      >
                        {t("Revoke")}
                      </button>
                    </form>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
