import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Settings2, Users } from "lucide-react";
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
import { revokeInvitation } from "@/lib/auth-actions";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/tenant";
import { AssignMemberDialog } from "./assign-member-dialog";
import { InviteStaffForm } from "./invite-form";

export const metadata: Metadata = {
  title: "Team",
};

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export default async function TeamPage() {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.staffManage);

  const [members, invitations, roles, classes, subjects, pairs] =
    await Promise.all([
      db.membership.findMany({
        where: { institutionId: tenant.institution.id },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          status: true,
          title: true,
          createdAt: true,
          user: {
            select: { name: true, email: true, lastLoginAt: true },
          },
          role: { select: { name: true } },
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
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      db.classSubject.findMany({
        where: { isActive: true },
        select: { classId: true, subjectId: true },
      }),
    ]);

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/settings"
        className="flex w-fit items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Setting
      </Link>

      <PageHeader
        title="Team"
        description={`People with access to ${tenant.institution.name}. Role changes apply the next time a teammate signs in.`}
      />

      <InviteStaffForm roles={roles} />

      <div className="rounded-card bg-card p-2">
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 className="text-lg font-semibold">Members</h2>
          <span className="text-sm text-muted-foreground">
            {members.length} {members.length === 1 ? "person" : "people"}
          </span>
        </div>
        {members.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No members yet"
            description="Invite an admin or teacher to give them access."
            className="m-3"
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Classes &amp; subjects</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead className="text-right">Action</TableHead>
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
                    <TableCell>{member.role?.name ?? "No role"}</TableCell>
                    <TableCell>
                      {member.teachingAssignments.length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          None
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
                              +{extra} more
                            </span>
                          ) : null}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          member.status === "ACTIVE" ? "success" : "warning"
                        }
                      >
                        {member.status === "ACTIVE" ? "Active" : member.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {member.user.lastLoginAt
                        ? dateFormatter.format(member.user.lastLoginAt)
                        : "Never"}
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
                            aria-label={`Assign classes and subjects to ${
                              member.user.name ?? member.user.email
                            }`}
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
          <h2 className="text-lg font-semibold">Pending invitations</h2>
          <span className="text-sm text-muted-foreground">
            {invitations.length}
          </span>
        </div>
        {invitations.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted-foreground">
            No pending invitations. Invited people appear here until they join
            or the link expires.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invitations.map((invitation) => (
                <TableRow key={invitation.id}>
                  <TableCell className="text-foreground">
                    {invitation.email}
                  </TableCell>
                  <TableCell>{invitation.role?.name ?? "No role"}</TableCell>
                  <TableCell>
                    {dateFormatter.format(invitation.expiresAt)}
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
                        Revoke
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
