import type { Metadata } from "next";
import Link from "next/link";
import { Lock, Pencil, Plus, ShieldCheck, SlidersHorizontal, Trash2 } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { db } from "@/lib/db";
import {
  createPlatformRole,
  deletePlatformRole,
  updatePlatformRole,
} from "@/lib/master-actions";

export const metadata: Metadata = {
  title: "Roles",
};

export default async function RolesPage() {
  const [roles, permissionCount] = await Promise.all([
    db.role.findMany({
      where: { scope: "PLATFORM" },
      orderBy: [{ isSystem: "desc" }, { name: "asc" }],
      select: {
        id: true,
        key: true,
        name: true,
        description: true,
        isSystem: true,
        _count: { select: { permissions: true, platformMembers: true } },
      },
    }),
    db.permission.count(),
  ]);

  const newRole = (
    <ActionDialog
      trigger={
        <Button>
          <Plus />
          New role
        </Button>
      }
      title="Create a platform role"
      description="Create the role now, then choose its permissions on the role's own screen."
      action={createPlatformRole}
      submitLabel="Create role"
    >
      <FormGrid>
        <Field label="Role name" htmlFor="role-name">
          <Input id="role-name" name="name" placeholder="Content reviewer" required />
        </Field>
        <Field label="Description" htmlFor="role-description" className="sm:col-span-2">
          <Textarea
            id="role-description"
            name="description"
            rows={2}
            placeholder="What this person does on the master dashboard."
          />
        </Field>
      </FormGrid>
    </ActionDialog>
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Roles"
        description="What each platform staff member can see and do on the master dashboard."
        actions={newRole}
      />

      {roles.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No platform roles"
          description="Create a role, then grant it the areas its staff need."
          action={newRole}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {roles.map((role) => (
            <Card key={role.id} className="gap-4 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-medium">{role.name}</h2>
                    {role.isSystem ? (
                      <Badge variant="muted">
                        <Lock className="size-3" />
                        Built-in
                      </Badge>
                    ) : null}
                  </div>
                  <p className="font-mono text-xs text-muted-foreground">{role.key}</p>
                </div>
                <div className="shrink-0 text-right text-sm">
                  <p className="tabular-nums">
                    {role._count.permissions}/{permissionCount} permissions
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {role._count.platformMembers} staff
                  </p>
                </div>
              </div>

              {role.description ? (
                <p className="text-sm text-muted-foreground">{role.description}</p>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  <Button variant="outline" size="sm" asChild>
                    <Link href={`/master/roles/${role.id}`}>
                      <SlidersHorizontal />
                      Permissions
                    </Link>
                  </Button>
                  <ActionDialog
                    trigger={
                      <Button variant="ghost" size="sm">
                        <Pencil />
                        Edit
                      </Button>
                    }
                    title={`Edit ${role.name}`}
                    action={updatePlatformRole}
                    submitLabel="Save role"
                  >
                    <input type="hidden" name="roleId" value={role.id} />
                    <FormGrid>
                      <Field label="Role name" htmlFor={`rname-${role.id}`}>
                        <Input
                          id={`rname-${role.id}`}
                          name="name"
                          defaultValue={role.name}
                          required
                        />
                      </Field>
                      <Field
                        label="Description"
                        htmlFor={`rdesc-${role.id}`}
                        className="sm:col-span-2"
                      >
                        <Textarea
                          id={`rdesc-${role.id}`}
                          name="description"
                          rows={2}
                          defaultValue={role.description ?? ""}
                        />
                      </Field>
                    </FormGrid>
                  </ActionDialog>
                </div>

                {role.isSystem ? null : (
                  <ActionForm
                    action={deletePlatformRole}
                    values={{ roleId: role.id }}
                    variant="ghost"
                    disabled={role._count.platformMembers > 0}
                    confirm={`Delete ${role.name}? This removes its permission set.`}
                  >
                    <Trash2 />
                    Delete
                  </ActionForm>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card className="gap-1 p-4 text-sm text-muted-foreground">
        Institution roles are created per school from that institution&apos;s People
        tab. This screen only controls access to the master dashboard.
      </Card>
    </div>
  );
}
