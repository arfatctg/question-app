import type { Metadata } from "next";
import Link from "next/link";
import { Pencil, Plus, ShieldCheck } from "lucide-react";
import { auth } from "@/auth";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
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
import { db } from "@/lib/db";
import { dateFormat, userStatus } from "@/lib/master-labels";
import {
  createPlatformStaff,
  removePlatformAccess,
  setPlatformStaffRole,
  setPlatformStaffStatus,
} from "@/lib/master-actions";

export const metadata: Metadata = {
  title: "Staff",
};

export default async function StaffPage() {
  const session = await auth();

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
            Add staff
          </Button>
        }
        title="Create a platform staff account"
        description="A temporary password is generated and shown once. Share it with the team member so they can sign in and change it."
        action={createPlatformStaff}
        submitLabel="Create account"
        closeOnSuccess={false}
      >
        <FormGrid>
          <Field label="Full name" htmlFor="staff-name">
            <Input id="staff-name" name="name" placeholder="Rumana Haque" required />
          </Field>
          <Field label="Email" htmlFor="staff-email">
            <Input
              id="staff-email"
              name="email"
              type="email"
              placeholder="rumana@questionpaper.app"
              required
            />
          </Field>
          <Field
            label="Role"
            htmlFor="staff-role"
            hint="Roles decide which master areas this person can open."
            className="sm:col-span-2"
          >
            <Select name="roleId" defaultValue={roles[0]?.id}>
              <SelectTrigger id="staff-role">
                <SelectValue placeholder="Choose a role" />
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
          Create a role first
        </Link>
      </Button>
    );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Staff"
        description="Platform staff who can reach the master dashboard, and the role that limits what they see."
        actions={inviteButton}
      />

      {staff.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No staff accounts"
          description="Add a team member and give them a master role such as reviewer, support or finance."
        />
      ) : (
        <Card className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Staff</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>2FA</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead className="text-right">Actions</TableHead>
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
                            you
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">{person.email}</p>
                    </TableCell>
                    <TableCell>
                      {person.isPlatformAdmin ? (
                        <Badge variant="brand">Super admin</Badge>
                      ) : person.platformRole ? (
                        <span className="text-sm">{person.platformRole.name}</span>
                      ) : (
                        <span className="text-sm text-muted-foreground">No access</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {person.twoFactorEnabled ? "On" : "Off"}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {person.lastLoginAt
                        ? dateFormat.format(person.lastLoginAt)
                        : "Never"}
                    </TableCell>
                    <TableCell>
                      {person.isPlatformAdmin ? (
                        <p className="text-right text-xs text-muted-foreground">
                          Managed by seed
                        </p>
                      ) : (
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          <ActionDialog
                            trigger={
                              <Button variant="ghost" size="sm">
                                <Pencil />
                                Role
                              </Button>
                            }
                            title={`Change the role for ${person.name}`}
                            description="The new permissions take effect the next time they sign in."
                            action={setPlatformStaffRole}
                            submitLabel="Save role"
                          >
                            <input type="hidden" name="userId" value={person.id} />
                            <Field label="Role" htmlFor={`role-${person.id}`}>
                              <Select
                                name="roleId"
                                defaultValue={person.platformRole?.id ?? roles[0]?.id}
                              >
                                <SelectTrigger id={`role-${person.id}`}>
                                  <SelectValue placeholder="Choose a role" />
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
                                    ? `Suspend ${person.email}? They will be signed out and cannot sign in.`
                                    : undefined
                                }
                              >
                                {person.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                              </ActionForm>
                              <ActionForm
                                action={removePlatformAccess}
                                values={{ userId: person.id }}
                                variant="ghost"
                                confirm={`Remove master access from ${person.email}? Their account stays, but the dashboard closes to them.`}
                              >
                                Remove access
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
        Institution teachers and admins are managed from each institution&apos;s
        People tab. This screen covers platform-only access to the master
        dashboard.
      </Card>
    </div>
  );
}
