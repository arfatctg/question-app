import { Pencil, Plus, Trash2 } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PRIMARY_SECTION_SHAPES, type SectionTypeTarget } from "@/lib/group-kinds";
import {
  createSectionType,
  deleteSectionType,
  toggleSectionType,
  updateSectionType,
} from "@/lib/section-type-actions";
import { loadSectionTypes } from "@/lib/section-types";
import {
  SectionTypeFields,
  type TaxonomyClassroom,
} from "./section-type-fields";

export async function SectionsTab() {
  const t = await getT();
  const [sectionTypes, classroomRows, subjects, usedCounts] = await Promise.all([
    loadSectionTypes(),
    db.class.findMany({
      where: { level: { lte: 5 } },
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
    db.subject.findMany({
      select: { id: true, name: true, nameBn: true },
    }),
    db.question.groupBy({
      by: ["groupKind"],
      where: { type: "GROUP", deletedAt: null },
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

  const classById = new Map(classrooms.map((room) => [room.id, room]));
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]));
  const usedByKey = new Map(
    usedCounts.flatMap((row) =>
      row.groupKind ? [[row.groupKind, row._count._all] as const] : [],
    ),
  );

  function badgesFor(targets: SectionTypeTarget[]) {
    const byClass = new Map<string, string[]>();
    for (const target of targets) {
      const names = byClass.get(target.classId) ?? [];
      const subject = subjectById.get(target.subjectId);
      if (subject) names.push(subject.nameBn);
      byClass.set(target.classId, names);
    }
    return Array.from(byClass.entries())
      .sort((a, b) => (classById.get(a[0])?.level ?? 0) - (classById.get(b[0])?.level ?? 0))
      .map(([classId, names]) => {
        const classroom = classById.get(classId);
        return {
          key: classId,
          label: [classroom?.nameBn, names.join(", ")].filter(Boolean).join(" · "),
          title: classroom?.name,
        };
      });
  }

  return (
    <Card className="gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-medium">{t("Primary sections")}</h2>
          <p className="text-sm text-muted-foreground">
            {t(
              "The section types classes 1–5 build their question papers from — শব্দার্থ, মিলকরণ and so on.",
            )}
          </p>
        </div>
        <ActionDialog
          trigger={
            <Button>
              <Plus />
              {t("Add section type")}
            </Button>
          }
          title={t("Add a section type")}
          action={createSectionType}
          submitLabel={t("Add section type")}
          wide
        >
          <SectionTypeFields classrooms={classrooms} />
        </ActionDialog>
      </div>

      {sectionTypes.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">
          {t("No section types yet. Add the sections primary papers are built from.")}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-16">#</TableHead>
              <TableHead>{t("Section type")}</TableHead>
              <TableHead>{t("Prints as")}</TableHead>
              <TableHead>{t("Marks")}</TableHead>
              <TableHead>{t("Classes and subjects")}</TableHead>
              <TableHead>{t("Sections")}</TableHead>
              <TableHead>{t("Status")}</TableHead>
              <TableHead className="text-right">{t("Actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sectionTypes.map((row) => {
              const used = usedByKey.get(row.key) ?? 0;
              const shapeLabel =
                PRIMARY_SECTION_SHAPES.find((shape) => shape.value === row.shape)
                  ?.label ?? row.shape;
              const badges = badgesFor(row.targets);
              return (
                <TableRow key={row.id}>
                  <TableCell className="tabular-nums">{row.order}</TableCell>
                  <TableCell>
                    <p className="font-medium">{row.label}</p>
                    <p className="font-bengali text-xs text-muted-foreground">
                      {row.labelBn}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {row.key}
                    </p>
                  </TableCell>
                  <TableCell className="text-sm">{t.text(shapeLabel)}</TableCell>
                  <TableCell className="text-sm tabular-nums">
                    {row.perItemMarks} × {row.defaultChoose}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {badges.length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          {t("No classes or subjects")}
                        </span>
                      ) : (
                        badges.map((badge) => (
                          <Badge key={badge.key} variant="muted" title={badge.title}>
                            {badge.label}
                          </Badge>
                        ))
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums">{used}</TableCell>
                  <TableCell>
                    <Badge variant={row.isActive ? "success" : "muted"}>
                      {row.isActive ? t("Active") : t("Disabled")}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      <ActionDialog
                        trigger={
                          <Button variant="ghost" size="sm">
                            <Pencil />
                            {t("Edit")}
                          </Button>
                        }
                        title={t("Edit {name}", { name: row.label })}
                        action={updateSectionType}
                        submitLabel={t("Save section type")}
                        wide
                      >
                        <SectionTypeFields classrooms={classrooms} row={row} />
                      </ActionDialog>
                      <ActionForm
                        action={toggleSectionType}
                        values={{ sectionTypeId: row.id }}
                        variant="ghost"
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
                        confirm={t("Delete {name}? This cannot be undone.", {
                          name: row.label,
                        })}
                      >
                        <Trash2 className="size-4" />
                        {t("Delete")}
                      </ActionForm>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}
