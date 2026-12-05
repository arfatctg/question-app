import { ArrowRight, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { SECTION_SHAPES } from "@/lib/group-kinds";
import {
  createSectionType,
  deleteSectionType,
  toggleSectionType,
  updateSectionType,
} from "@/lib/section-type-actions";
import { loadSectionTypes } from "@/lib/section-types";
import { AssignTargetsDrawer } from "./assign-targets-drawer";
import {
  SectionTypeFields,
  type TaxonomyClassroom,
} from "./section-type-fields";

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

      {sectionTypes.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">
          {t("No question types yet. Add the types each class and subject offers.")}
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {sectionTypes.map((row) => {
            const used = usedByKey.get(row.key) ?? 0;
            const shapeLabel =
              SECTION_SHAPES.find((shape) => shape.value === row.shape)?.label ??
              row.shape;
            const classIds = new Set(row.targets.map((target) => target.classId));
            const classCount = classIds.size;
            const subjectCount = row.targets.length;

            return (
              <Card
                key={row.id}
                className="flex flex-col rounded-3xl border border-border/60 bg-white p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-xs text-muted-foreground">
                        #{row.order}
                      </span>
                      <h3 className="truncate text-base font-semibold">
                        {row.label}
                      </h3>
                    </div>
                    <p className="mt-0.5 truncate font-bengali text-sm text-muted-foreground">
                      {row.labelBn}
                    </p>
                    <code className="mt-2 inline-block rounded-md bg-surface px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {row.key}
                    </code>
                  </div>
                  <Badge variant={row.isActive ? "success" : "muted"}>
                    {row.isActive ? t("Active") : t("Disabled")}
                  </Badge>
                </div>

                <dl className="my-4 grid grid-cols-3 gap-2 rounded-2xl border border-border/50 bg-surface/50 p-3">
                  <div>
                    <dt className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                      {t("Prints as")}
                    </dt>
                    <dd className="mt-0.5 text-xs font-medium leading-snug">
                      {t.text(shapeLabel)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                      {t("Marks")}
                    </dt>
                    <dd className="mt-0.5 text-xs font-medium tabular-nums">
                      {row.perItemMarks} × {row.defaultChoose}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                      {t("Questions")}
                    </dt>
                    <dd className="mt-0.5 text-xs font-semibold tabular-nums">
                      {used.toLocaleString()}
                    </dd>
                  </div>
                </dl>

                <AssignTargetsDrawer
                  classrooms={classrooms}
                  row={row}
                  trigger={
                    <button
                      type="button"
                      className="group mb-4 flex w-full items-center justify-between gap-3 rounded-xl border border-dashed border-border px-3.5 py-2.5 text-xs transition hover:border-foreground hover:bg-surface/60"
                    >
                      <span className="text-left font-medium text-muted-foreground group-hover:text-foreground">
                        {classCount > 0 ? (
                          t("Enabled in {classes} classes · {subjects} subjects", {
                            classes: classCount,
                            subjects: subjectCount,
                          })
                        ) : (
                          <span className="text-[#7a4a00]">
                            {t("Not assigned to any class yet")}
                          </span>
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 font-semibold text-foreground">
                        {t("Configure")}
                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </button>
                  }
                />

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                  <div className="flex items-center gap-1">
                    <AssignTargetsDrawer
                      classrooms={classrooms}
                      row={row}
                      trigger={
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="px-2 text-muted-foreground hover:text-foreground"
                        >
                          {t("Assign classes")}
                        </Button>
                      }
                    />
                    <ActionDialog
                      trigger={
                        <Button
                          variant="ghost"
                          size="sm"
                          className="px-2 text-muted-foreground hover:text-foreground"
                        >
                          <Pencil />
                          {t("Edit")}
                        </Button>
                      }
                      title={t("Edit {name}", { name: row.label })}
                      action={updateSectionType}
                      submitLabel={t("Save question type")}
                      wide
                    >
                      <SectionTypeFields classrooms={classrooms} row={row} />
                    </ActionDialog>
                  </div>
                  <div className="flex items-center gap-1">
                    <ActionForm
                      action={toggleSectionType}
                      values={{ sectionTypeId: row.id }}
                      variant="ghost"
                      size="sm"
                      className="[&_button]:px-2 [&_button]:text-muted-foreground"
                      confirm={
                        row.isActive
                          ? t(
                              "Disable {name}? Saved sections keep printing, but it can no longer be chosen.",
                              { name: row.label },
                            )
                          : undefined
                      }
                    >
                      {row.isActive ? t("Disable") : t("Enable")}
                    </ActionForm>
                    <ActionForm
                      action={deleteSectionType}
                      values={{ sectionTypeId: row.id }}
                      variant="ghost"
                      size="sm"
                      className="[&_button]:px-2 [&_button]:text-muted-foreground hover:[&_button]:text-destructive"
                      confirm={t("Delete {name}? This cannot be undone.", {
                        name: row.label,
                      })}
                    >
                      <Trash2 className="size-4" />
                      {t("Delete")}
                    </ActionForm>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
