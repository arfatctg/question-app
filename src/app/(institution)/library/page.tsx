import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  emptyLibraryFilters,
  listLibraryQuestions,
  parseLibraryFilters,
} from "@/lib/library-queries";
import { resolveQuestionScope } from "@/lib/paper-access";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requireTenant } from "@/lib/tenant";
import { db } from "@/lib/db";
import { LibraryWorkspace } from "./library-workspace";

export const metadata: Metadata = {
  title: "My Library",
};

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.libraryView) && !can(tenant, PERMISSIONS.questionView)) {
    redirect("/home?denied=1");
  }

  const viewer = {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };
  const questionScope = resolveQuestionScope(viewer, tenant.membership?.permissions);

  const search = await searchParams;
  const filters = Object.keys(search).length
    ? parseLibraryFilters(search)
    : emptyLibraryFilters("CQ");

  const [initial, classes, links] = await Promise.all([
    listLibraryQuestions({
      institutionId: tenant.institution.id,
      userId: tenant.user.id,
      questionScope,
      filters,
    }),
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: { id: true, name: true },
    }),
    db.classSubject.findMany({
      where: { isActive: true, subject: { isActive: true } },
      orderBy: { subject: { name: "asc" } },
      select: {
        id: true,
        classId: true,
        subjectId: true,
        subject: { select: { name: true } },
      },
    }),
  ]);

  return (
    <LibraryWorkspace
      initial={initial}
      initialFilters={filters}
      classes={classes}
      classSubjects={links}
      permissions={{
        canEdit: can(tenant, PERMISSIONS.questionUpdate),
        canDelete: can(tenant, PERMISSIONS.questionDelete),
        canCreate: can(tenant, PERMISSIONS.questionCreate),
        canAddToPaper:
          can(tenant, PERMISSIONS.paperCreate) ||
          can(tenant, PERMISSIONS.paperUpdate),
      }}
    />
  );
}
