import { MailPlus, UserX, UserCheck } from "lucide-react";
import { auth } from "@/auth";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { ChangeUserPasswordDialog } from "@/components/master/change-user-password-dialog";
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
import { formatDate, formatDateTime } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { membershipStatus, userStatus } from "@/lib/master-labels";
import { PERMISSIONS } from "@/lib/permissions";
import { canMaster } from "@/lib/session";
import {
  inviteInstitutionStaff,
  revokeInstitutionInvitation,
  setMembershipRole,
  setMembershipStatus,
} from "@/lib/master-actions";

export async function PeopleTab({ institutionId }: { institutionId: string }) {
  const [t, locale, session] = await Promise.all([getT(), getLocale(), auth()]);
  const isSuperAdmin = Boolean(session?.user?.isPlatformAdmin);
  const canChangeInstPasswords = Boolean(
    isSuperAdmin ||
      (session && canMaster(session, PERMISSIONS.institutionPasswordManage)),
  );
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
            isPlatformAdmin: true,
            platformRoleId: true,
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
            <h2 className="text-xl font-medium">{t("People")}</h2>
            <p className="text-sm text-muted-foreground">
              {t("School admins manage their own team. You can step in to invite, change a role or suspend access.")}
            </p>
          </div>
          <ActionDialog
            trigger={
              <Button>
                <MailPlus />
                {t("Invite person")}
              </Button>
            }
            title={t("Invite to the institution")}
            description={t("The invitation link is valid for 7 days and is shown once, so copy it before closing.")}
            action={inviteInstitutionStaff}
            submitLabel={t("Create invitation")}
            closeOnSuccess={false}
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <Field label={t("Email address")} htmlFor="invite-email">
              <Input
                id="invite-email"
                name="email"
                type="email"
                placeholder="teacher@school.edu.bd"
                required
              />
            </Field>
            <Field label={t("Role")} htmlFor="invite-role">
              <Select name="roleKey" defaultValue={roles[0]?.key}>
                <SelectTrigger id="invite-role">
                  <SelectValue placeholder={t("Choose a role")} />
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
            title={t("No team members yet")}
            description={t("Invite the school admin first — they can then add teachers from their dashboard.")}
          />
        ) : (
          <div className="overflow-hidden rounded-card bg-surface/60 p-1">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t("Person")}</TableHead>
                  <TableHead>{t("Role")}</TableHead>
                  <TableHead>{t("Status")}</TableHead>
                  <TableHead>{t("Last sign-in")}</TableHead>
                  <TableHead className="text-right">{t("Actions")}</TableHead>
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
                          <Badge variant={status.variant}>{t(status.label)}</Badge>
                          {member.user.status !== "ACTIVE" ? (
                            <Badge variant={accountStatus.variant}>
                              {t("Account {status}", { status: t(accountStatus.label) })}
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {member.user.lastLoginAt
                          ? formatDateTime(locale, member.user.lastLoginAt)
                          : t("Never")}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {canChangeInstPasswords &&
                          (isSuperAdmin ||
                            (!member.user.isPlatformAdmin &&
                              member.user.platformRoleId === null)) ? (
                            <ChangeUserPasswordDialog
                              userId={member.user.id}
                              userName={member.user.name ?? member.user.email}
                              userEmail={member.user.email}
                              institutionId={institutionId}
                              requireCurrentPassword={member.user.isPlatformAdmin}
                            />
                          ) : null}
                          <ActionDialog
                            trigger={
                              <Button variant="ghost" size="sm">
                                {t("Change role")}
                              </Button>
                            }
                            title={t("Role for {name}", {
                              name: member.user.name ?? member.user.email,
                            })}
                            action={setMembershipRole}
                            submitLabel={t("Save role")}
                          >
                            <input type="hidden" name="membershipId" value={member.id} />
                            <Field label={t("Role")} htmlFor={`role-${member.id}`}>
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
                              confirm={t("Suspend {email}? They keep their account but lose access to this institution.", { email: member.user.email })}
                            >
                              <UserX />
                              {t("Suspend")}
                            </ActionForm>
                          ) : (
                            <ActionForm
                              action={setMembershipStatus}
                              values={{ membershipId: member.id, status: "ACTIVE" }}
                              variant="ghost"
                            >
                              <UserCheck />
                              {t("Restore")}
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
        <h2 className="text-xl font-medium">{t("Pending invitations")}</h2>
        {invitations.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            {t("No pending invitations. Invited people appear here until they accept.")}
          </p>
        ) : (
          <div className="overflow-hidden rounded-card bg-surface/60 p-1">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t("Email")}</TableHead>
                  <TableHead>{t("Role")}</TableHead>
                  <TableHead>{t("Expires")}</TableHead>
                  <TableHead className="text-right">{t("Actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((invitation) => (
                  <TableRow key={invitation.id}>
                    <TableCell>{invitation.email}</TableCell>
                    <TableCell>{invitation.role?.name ?? "—"}</TableCell>
                    <TableCell className="text-xs">
                      {formatDate(locale, invitation.expiresAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <ActionForm
                        action={revokeInstitutionInvitation}
                        values={{ invitationId: invitation.id }}
                        variant="ghost"
                        confirm={t("Revoke the invitation for {email}?", { email: invitation.email })}
                      >
                        {t("Revoke")}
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
