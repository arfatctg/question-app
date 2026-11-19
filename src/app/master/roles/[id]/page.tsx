import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PermissionForm, type PermissionGroup } from "./permission-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Role permissions") };
}

export default async function RoleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = await getT();
  const { id } = await params;

  const role = await db.role.findFirst({
    where: { id, scope: "PLATFORM" },
    select: {
      id: true,
      name: true,
      key: true,
      description: true,
      isSystem: true,
      permissions: { select: { permissionId: true, permission: { select: { key: true } } } },
      _count: { select: { platformMembers: true } },
    },
  });
  if (!role) notFound();

  const permissions = await db.permission.findMany({
    orderBy: [{ group: "asc" }, { name: "asc" }],
    select: { key: true, name: true, description: true, group: true },
  });

  const groups: PermissionGroup[] = [];
  for (const permission of permissions) {
    const last = groups.at(-1);
    if (last && last.group === permission.group) {
      last.permissions.push(permission);
    } else {
      groups.push({
        group: permission.group,
        permissions: [permission],
      });
    }
  }

  const saved: Record<string, boolean> = {};
  for (const entry of role.permissions) saved[entry.permission.key] = true;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Button variant="ghost" size="sm" asChild>
          <Link href="/master/roles">
            <ArrowLeft />
            {t("All roles")}
          </Link>
        </Button>
      </div>

      <PageHeader
        title={role.name}
        description={
          role.description ??
          t("Choose the master dashboard areas this role can open. Changes apply when staff next sign in.")
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {role.isSystem ? (
              <Badge variant="muted">
                <Lock className="size-3" />
                {t("Built-in")}
              </Badge>
            ) : null}
            <Badge variant="outline">
              {t.plural(role._count.platformMembers, {
                one: "{count} staff",
                other: "{count} staff",
              })}
            </Badge>
            <Badge variant="outline">{role.key}</Badge>
          </div>
        }
      />

      <PermissionForm roleId={role.id} groups={groups} saved={saved} />
    </div>
  );
}
