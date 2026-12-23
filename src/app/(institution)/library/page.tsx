import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { filterClassesByEnabledLevels } from "@/lib/institution-types";
import { isPrimaryLevel } from "@/lib/group-kinds";
import {
  emptyLibraryFilters,
  listLibraryQuestions,
  parseLibraryFilters,
} from "@/lib/library-queries";
import { resolveQuestionScope } from "@/lib/paper-access";
import { PERMISSIONS } from "@/lib/permissions";
import { loadActiveSectionTypes } from "@/lib/section-types";
import { can, requireTenant, tenantViewer } from "@/lib/tenant";
import { LibraryWorkspace } from "./library-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("My Library") };
}

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.libraryView) && !can(tenant, PERMISSIONS.questionView)) {
    redirect("/home?denied=1");
  }

  const viewer = tenantViewer(tenant);
  const questionScope = resolveQuestionScope(viewer, tenant.membership?.permissions);

  const search = await searchParams;
  const filters = Object.keys(search).length
    ? parseLibraryFilters(search)
    : emptyLibraryFilters("CQ");

  const [initial, rawClasses, links, sectionTypes] = await Promise.all([
    listLibraryQuestions({
      institutionId: tenant.institution.id,
      userId: tenant.user.id,
      questionScope,
      filters,
    }),
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: {
        id: true,
        name: true,
        nameBn: true,
        level: true,
        curriculumClassId: true,
      },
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
    loadActiveSectionTypes(),
  ]);

  const classes = filterClassesByEnabledLevels(
    rawClasses,
    tenant.institution.enabledClassLevels,
  );

  // A class that shares another class's curriculum has no links of its own;
  // show the owner's subjects and chapters under the shared class.
  const sharedLinks = classes.flatMap((row) =>
    row.curriculumClassId
      ? links
          .filter((link) => link.classId === row.curriculumClassId)
          .map((link) => ({ ...link, classId: row.id }))
      : [],
  );
  const classSubjects = [
    ...links.map((link) => ({
      id: link.id,
      classId: link.classId,
      subjectId: link.subjectId,
      subject: link.subject,
    })),
    ...sharedLinks,
  ];

  const primaryClasses = classes
    .filter((row) => isPrimaryLevel(row.level))
    .map((row) => ({
      id: row.id,
      name: row.name,
      nameBn: row.nameBn,
      level: row.level,
    }));
  const initialTab =
    typeof search.tab === "string" && search.tab === "primary"
      ? "primary"
      : "questions";

  return (
    <LibraryWorkspace
      initial={initial}
      initialFilters={filters}
      classes={classes
        .filter((row) => !isPrimaryLevel(row.level))
        .map((row) => ({ id: row.id, name: row.name }))}
      classSubjects={classSubjects}
      primaryClasses={primaryClasses}
      sectionTypes={sectionTypes}
      initialTab={initialTab}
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
