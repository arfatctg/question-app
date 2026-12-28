import type { Metadata } from "next";
import Link from "next/link";
import { Pencil, Plus, ShieldCheck } from "lucide-react";
import { auth } from "@/auth";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { ChangeUserPasswordDialog } from "@/components/master/change-user-password-dialog";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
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
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { userStatus } from "@/lib/master-labels";
import {
  createPlatformStaff,
  removePlatformAccess,
  setPlatformStaffRole,
  setPlatformStaffStatus,
} from "@/lib/master-actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Staff") };
}

export default async function StaffPage() {
  const t = await getT();
  const locale = await getLocale();
  const session = await auth();
  const isSuperAdmin = Boolean(session?.user?.isPlatformAdmin);

  const [staff, roles] = await Promise.all([
    db.user.findMany({
      where: {
        OR: [{ platformRoleId: { not: null } }, { isPlatformAdmin: true }],
      },
      orderBy: [{ isPlatformAdmin: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        isPlatformAdmin: true,
        twoFactorEnabled: true,
        lastLoginAt: true,
        platformRole: { select: { id: true, name: true, key: true } },
      },
    }),
    db.role.findMany({
      where: { scope: "PLATFORM" },
      orderBy: [{ isSystem: "desc" }, { name: "asc" }],
      select: { id: true, name: true, key: true },
    }),
  ]);

  const inviteButton =
    roles.length > 0 ? (
      <ActionDialog
        trigger={
          <Button>
            <Plus />
            {t("Add staff")}
          </Button>
        }
        title={t("Create a platform staff account")}
        description={t("A temporary password is generated and shown once. Share it with the team member so they can sign in and change it.")}
        action={createPlatformStaff}
        submitLabel={t("Create account")}
        closeOnSuccess={false}
      >
        <FormGrid>
          <Field label={t("Full name")} htmlFor="staff-name">
            <Input id="staff-name" name="name" placeholder={t("Rumana Haque")} required />
          </Field>
          <Field label={t("Email")} htmlFor="staff-email">
            <Input
              id="staff-email"
              name="email"
              type="email"
              placeholder="rumana@questionpaper.app"
              required
            />
          </Field>
          <Field
            label={t("Role")}
            htmlFor="staff-role"
            hint={t("Roles decide which master areas this person can open.")}
            className="sm:col-span-2"
          >
            <Select name="roleId" defaultValue={roles[0]?.id}>
              <SelectTrigger id="staff-role">
                <SelectValue placeholder={t("Choose a role")} />
              </SelectTrigger>
              <SelectContent>
                {roles.map((role) => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </FormGrid>
      </ActionDialog>
    ) : (
      <Button asChild>
        <Link href="/master/roles">
          <ShieldCheck />
          {t("Create a role first")}
        </Link>
      </Button>
    );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Staff")}
        description={t("Platform staff who can reach the master dashboard, and the role that limits what they see.")}
        actions={inviteButton}
      />

      {staff.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title={t("No staff accounts")}
          description={t("Add a team member and give them a master role such as reviewer, support or finance.")}
        />
      ) : (
        <Card className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("Staff")}</TableHead>
                <TableHead>{t("Role")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead>{t("2FA")}</TableHead>
                <TableHead>{t("Last sign-in")}</TableHead>
                <TableHead className="text-right">{t("Actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {staff.map((person) => {
                const isSelf = person.id === session?.user?.id;
                const status = userStatus[person.status];
                return (
                  <TableRow key={person.id}>
                    <TableCell>
                      <p className="font-medium">
                        {person.name}
                        {isSelf ? (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            {t("you")}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">{person.email}</p>
                    </TableCell>
                    <TableCell>
                      {person.isPlatformAdmin ? (
                        <Badge variant="brand">{t("Super admin")}</Badge>
                      ) : person.platformRole ? (
                        <span className="text-sm">{person.platformRole.name}</span>
                      ) : (
                        <span className="text-sm text-muted-foreground">{t("No access")}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={status.variant}>{t(status.label)}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {person.twoFactorEnabled ? t("On") : t("Off")}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {person.lastLoginAt
                        ? formatDate(locale, person.lastLoginAt)
                        : t("Never")}
                    </TableCell>
                    <TableCell>
                      {person.isPlatformAdmin ? (
                        <div className="flex items-center justify-end gap-1">
                          {isSuperAdmin ? (
                            <ChangeUserPasswordDialog
                              userId={person.id}
                              userName={person.name}
                              userEmail={person.email}
                              requireCurrentPassword
                            />
                          ) : (
                            <p className="text-right text-xs text-muted-foreground">
                              {t("Managed by seed")}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {isSuperAdmin ? (
                            <ChangeUserPasswordDialog
                              userId={person.id}
                              userName={person.name}
                              userEmail={person.email}
                            />
                          ) : null}
                          <ActionDialog
                            trigger={
                              <Button variant="ghost" size="sm">
                                <Pencil />
                                {t("Role")}
                              </Button>
                            }
                            title={t("Change the role for {name}", { name: person.name })}
                            description={t("The new permissions take effect the next time they sign in.")}
                            action={setPlatformStaffRole}
                            submitLabel={t("Save role")}
                          >
                            <input type="hidden" name="userId" value={person.id} />
                            <Field label={t("Role")} htmlFor={`role-${person.id}`}>
                              <Select
                                name="roleId"
                                defaultValue={person.platformRole?.id ?? roles[0]?.id}
                              >
                                <SelectTrigger id={`role-${person.id}`}>
                                  <SelectValue placeholder={t("Choose a role")} />
                                </SelectTrigger>
                                <SelectContent>
                                  {roles.map((role) => (
                                    <SelectItem key={role.id} value={role.id}>
                                      {role.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </Field>
                          </ActionDialog>

                          {isSelf ? null : (
                            <>
                              <ActionForm
                                action={setPlatformStaffStatus}
                                values={{
                                  userId: person.id,
                                  status:
                                    person.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
                                }}
                                variant="ghost"
                                confirm={
                                  person.status === "ACTIVE"
                                    ? t("Suspend {email}? They will be signed out and cannot sign in.", { email: person.email })
                                    : undefined
                                }
                              >
                                {person.status === "ACTIVE" ? t("Suspend") : t("Reactivate")}
                              </ActionForm>
                              <ActionForm
                                action={removePlatformAccess}
                                values={{ userId: person.id }}
                                variant="ghost"
                                confirm={t("Remove master access from {email}? Their account stays, but the dashboard closes to them.", { email: person.email })}
                              >
                                {t("Remove access")}
                              </ActionForm>
                            </>
                          )}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      <Card className="gap-1 p-4 text-sm text-muted-foreground">
        {t("Institution teachers and admins are managed from each institution's People tab. This screen covers platform-only access to the master dashboard.")}
      </Card>
    </div>
  );
}
