import { Plus } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { Button } from "@/components/ui/button";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { createSectionType } from "@/lib/section-type-actions";
import { loadSectionTypes } from "@/lib/section-types";
import { SectionTypeFields } from "./section-type-fields";
import { SectionsGrid } from "./sections-grid";
import type { TaxonomyClassroom } from "./class-subject-picker";

export async function SectionsTab() {
  const t = await getT();
  const [sectionTypes, classroomRows, groupUsed, typeUsed] = await Promise.all([
    loadSectionTypes(),
    db.class.findMany({
      // A class that shares another class's curriculum reads that class's
      // types, so only curriculum owners hold targets.
      where: { curriculumClassId: null },
      orderBy: { level: "asc" },
      select: {
        id: true,
        name: true,
        nameBn: true,
        level: true,
        subjects: {
          where: { isActive: true, subject: { isActive: true } },
          orderBy: { subject: { name: "asc" } },
          select: { subject: { select: { id: true, name: true, nameBn: true } } },
        },
      },
    }),
    db.question.groupBy({
      by: ["groupKind"],
      where: { groupKind: { not: null }, deletedAt: null },
      _count: { _all: true },
    }),
    db.question.groupBy({
      by: ["questionTypeKey"],
      where: { questionTypeKey: { not: null }, deletedAt: null },
      _count: { _all: true },
    }),
  ]);

  const classrooms: TaxonomyClassroom[] = classroomRows.map((room) => ({
    id: room.id,
    name: room.name,
    nameBn: room.nameBn,
    level: room.level,
    subjects: room.subjects.map((link) => link.subject),
  }));

  const usedByKey = new Map<string, number>();
  for (const row of [...groupUsed, ...typeUsed]) {
    const key = "groupKind" in row ? row.groupKind : row.questionTypeKey;
    if (!key) continue;
    usedByKey.set(key, (usedByKey.get(key) ?? 0) + row._count._all);
  }

  const rows = sectionTypes.map((row) => ({
    ...row,
    used: usedByKey.get(row.key) ?? 0,
  }));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-medium">{t("Question types")}</h2>
          <p className="text-sm text-muted-foreground">
            {t(
              "Configure question formats and assign which classes & subjects can use them.",
            )}
          </p>
        </div>
        <ActionDialog
          trigger={
            <Button>
              <Plus />
              {t("Add question type")}
            </Button>
          }
          title={t("Add a question type")}
          action={createSectionType}
          submitLabel={t("Add question type")}
          wide
        >
          <SectionTypeFields classrooms={classrooms} />
        </ActionDialog>
      </div>

      {rows.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">
          {t("No question types yet. Add the types each class and subject offers.")}
        </p>
      ) : (
        <SectionsGrid rows={rows} classrooms={classrooms} />
      )}
    </div>
  );
}
