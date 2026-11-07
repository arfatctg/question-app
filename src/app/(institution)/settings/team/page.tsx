import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Users } from "lucide-react";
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

  const [members, invitations, roles] = await Promise.all([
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
                <TableHead>Status</TableHead>
                <TableHead>Last sign-in</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => (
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
                </TableRow>
              ))}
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
