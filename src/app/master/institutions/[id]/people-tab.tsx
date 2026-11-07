import { MailPlus, UserX, UserCheck } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Field } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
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
import { db } from "@/lib/db";
import { dateFormat, dateTimeFormat, membershipStatus, userStatus } from "@/lib/master-labels";
import {
  inviteInstitutionStaff,
  revokeInstitutionInvitation,
  setMembershipRole,
  setMembershipStatus,
} from "@/lib/master-actions";

export async function PeopleTab({ institutionId }: { institutionId: string }) {
  const [members, invitations, roles] = await Promise.all([
    db.membership.findMany({
      where: { institutionId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        status: true,
        title: true,
        createdAt: true,
        role: { select: { key: true, name: true } },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            status: true,
            lastLoginAt: true,
          },
        },
      },
    }),
    db.invitation.findMany({
      where: { institutionId, acceptedAt: null },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        expiresAt: true,
        role: { select: { name: true } },
      },
    }),
    db.role.findMany({
      where: { institutionId: null, scope: "INSTITUTION" },
      orderBy: { name: "asc" },
      select: { key: true, name: true },
    }),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-medium">People</h2>
            <p className="text-sm text-muted-foreground">
              School admins manage their own team. You can step in to invite, change a
              role or suspend access.
            </p>
          </div>
          <ActionDialog
            trigger={
              <Button>
                <MailPlus />
                Invite person
              </Button>
            }
            title="Invite to the institution"
            description="The invitation link is valid for 7 days and is shown once, so copy it before closing."
            action={inviteInstitutionStaff}
            submitLabel="Create invitation"
            closeOnSuccess={false}
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <Field label="Email address" htmlFor="invite-email">
              <Input
                id="invite-email"
                name="email"
                type="email"
                placeholder="teacher@school.edu.bd"
                required
              />
            </Field>
            <Field label="Role" htmlFor="invite-role">
              <Select name="roleKey" defaultValue={roles[0]?.key}>
                <SelectTrigger id="invite-role">
                  <SelectValue placeholder="Choose a role" />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => (
                    <SelectItem key={role.key} value={role.key}>
                      {role.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </ActionDialog>
        </div>

        {members.length === 0 ? (
          <EmptyState
            icon={MailPlus}
            title="No team members yet"
            description="Invite the school admin first — they can then add teachers from their dashboard."
          />
        ) : (
          <div className="overflow-hidden rounded-card bg-surface/60 p-1">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Person</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last sign-in</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => {
                  const status = membershipStatus[member.status];
                  const accountStatus = userStatus[member.user.status];
                  return (
                    <TableRow key={member.id}>
                      <TableCell>
                        <p className="font-medium">{member.user.name ?? "—"}</p>
                        <p className="text-xs text-muted-foreground">
                          {member.user.email}
                        </p>
                      </TableCell>
                      <TableCell>{member.role?.name ?? member.title ?? "—"}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant={status.variant}>{status.label}</Badge>
                          {member.user.status !== "ACTIVE" ? (
                            <Badge variant={accountStatus.variant}>
                              Account {accountStatus.label.toLowerCase()}
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {member.user.lastLoginAt
                          ? dateTimeFormat.format(member.user.lastLoginAt)
                          : "Never"}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          <ActionDialog
                            trigger={
                              <Button variant="ghost" size="sm">
                                Change role
                              </Button>
                            }
                            title={`Role for ${member.user.name ?? member.user.email}`}
                            action={setMembershipRole}
                            submitLabel="Save role"
                          >
                            <input type="hidden" name="membershipId" value={member.id} />
                            <Field label="Role" htmlFor={`role-${member.id}`}>
                              <Select
                                name="roleKey"
                                defaultValue={member.role?.key ?? roles[0]?.key}
                              >
                                <SelectTrigger id={`role-${member.id}`}>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {roles.map((role) => (
                                    <SelectItem key={role.key} value={role.key}>
                                      {role.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </Field>
                          </ActionDialog>
                          {member.status === "ACTIVE" ? (
                            <ActionForm
                              action={setMembershipStatus}
                              values={{ membershipId: member.id, status: "SUSPENDED" }}
                              variant="ghost"
                              confirm={`Suspend ${member.user.email}? They keep their account but lose access to this institution.`}
                            >
                              <UserX />
                              Suspend
                            </ActionForm>
                          ) : (
                            <ActionForm
                              action={setMembershipStatus}
                              values={{ membershipId: member.id, status: "ACTIVE" }}
                              variant="ghost"
                            >
                              <UserCheck />
                              Restore
                            </ActionForm>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Card className="gap-3 p-5">
        <h2 className="text-xl font-medium">Pending invitations</h2>
        {invitations.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            No pending invitations. Invited people appear here until they accept.
          </p>
        ) : (
          <div className="overflow-hidden rounded-card bg-surface/60 p-1">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((invitation) => (
                  <TableRow key={invitation.id}>
                    <TableCell>{invitation.email}</TableCell>
                    <TableCell>{invitation.role?.name ?? "—"}</TableCell>
                    <TableCell className="text-xs">
                      {dateFormat.format(invitation.expiresAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <ActionForm
                        action={revokeInstitutionInvitation}
                        values={{ invitationId: invitation.id }}
                        variant="ghost"
                        confirm={`Revoke the invitation for ${invitation.email}?`}
                      >
                        Revoke
                      </ActionForm>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}
