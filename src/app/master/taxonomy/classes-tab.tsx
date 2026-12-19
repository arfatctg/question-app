import { Pencil, Plus, Trash2 } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { createClass, deleteClass, toggleClass, updateClass } from "@/lib/master-actions";

export async function ClassesTab() {
  const t = await getT();
  const classes = await db.class.findMany({
    orderBy: { level: "asc" },
    select: {
      id: true,
      name: true,
      nameBn: true,
      level: true,
      isActive: true,
      curriculumClassId: true,
      curriculumOwner: { select: { name: true } },
      _count: { select: { subjects: true, questions: true } },
    },
  });

  return (
    <Card className="gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-medium">{t("Classes")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("The shared class ladder every institution builds its question bank on.")}
          </p>
        </div>
        <ActionDialog
          trigger={
            <Button>
              <Plus />
              {t("Add class")}
            </Button>
          }
          title={t("Add a class")}
          action={createClass}
          submitLabel={t("Add class")}
        >
          <FormGrid>
            <Field label={t("English name")} htmlFor="class-name">
              <Input id="class-name" name="name" placeholder={t("Class 6")} required />
            </Field>
            <Field label={t("Bangla name")} htmlFor="class-name-bn">
              <Input id="class-name-bn" name="nameBn" placeholder="ষষ্ঠ শ্রেণি" required />
            </Field>
            <Field label={t("Level")} htmlFor="class-level" hint={t("1–20, unique. Drives ordering.")}>
              <Input
                id="class-level"
                name="level"
                type="number"
                min={1}
                max={20}
                required
              />
            </Field>
          </FormGrid>
        </ActionDialog>
      </div>

      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-16">{t("Level")}</TableHead>
            <TableHead>{t("Class")}</TableHead>
            <TableHead>{t("Subjects")}</TableHead>
            <TableHead>{t("Curriculum")}</TableHead>
            <TableHead>{t("Questions")}</TableHead>
            <TableHead>{t("Status")}</TableHead>
            <TableHead className="text-right">{t("Actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {classes.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="tabular-nums">{row.level}</TableCell>
              <TableCell>
                <p className="font-medium">{row.name}</p>
                <p className="font-bengali text-xs text-muted-foreground">
                  {row.nameBn}
                </p>
              </TableCell>
              <TableCell className="tabular-nums">{row._count.subjects}</TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {row.curriculumOwner
                  ? t("Uses {name}", { name: row.curriculumOwner.name })
                  : t("Own")}
              </TableCell>
              <TableCell className="tabular-nums">{row._count.questions}</TableCell>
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
                    title={t("Edit {name}", { name: row.name })}
                    action={updateClass}
                    submitLabel={t("Save class")}
                  >
                    <input type="hidden" name="classId" value={row.id} />
                    <FormGrid>
                      <Field label={t("English name")} htmlFor={`name-${row.id}`}>
                        <Input
                          id={`name-${row.id}`}
                          name="name"
                          defaultValue={row.name}
                          required
                        />
                      </Field>
                      <Field label={t("Bangla name")} htmlFor={`nameBn-${row.id}`}>
                        <Input
                          id={`nameBn-${row.id}`}
                          name="nameBn"
                          defaultValue={row.nameBn}
                          className="font-bengali"
                          required
                        />
                      </Field>
                      <Field label={t("Level")} htmlFor={`level-${row.id}`}>
                        <Input
                          id={`level-${row.id}`}
                          name="level"
                          type="number"
                          min={1}
                          max={20}
                          defaultValue={row.level}
                          required
                        />
                      </Field>
                      <Field
                        label={t("Shares curriculum with")}
                        htmlFor={`curriculum-${row.id}`}
                        hint={t("It will use that class's subjects, chapters, lessons and questions.")}
                      >
                        <select
                          id={`curriculum-${row.id}`}
                          name="curriculumClassId"
                          defaultValue={row.curriculumClassId ?? ""}
                          className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
                        >
                          <option value="">{t("Its own curriculum")}</option>
                          {classes
                            .filter((item) => item.id !== row.id)
                            .map((item) => (
                              <option
                                key={item.id}
                                value={item.id}
                                disabled={
                                  Boolean(item.curriculumClassId) &&
                                  item.curriculumClassId !== row.id
                                }
                              >
                                {item.name}
                              </option>
                            ))}
                        </select>
                      </Field>
                    </FormGrid>
                  </ActionDialog>
                  <ActionForm
                    action={toggleClass}
                    values={{ classId: row.id }}
                    variant="ghost"
                    confirm={
                      row.isActive
                        ? t("Disable {name}? It stays in existing papers but disappears from pickers.", { name: row.name })
                        : undefined
                    }
                  >
                    {row.isActive ? t("Disable") : t("Enable")}
                  </ActionForm>
                  <ActionForm
                    action={deleteClass}
                    values={{ classId: row.id }}
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("Delete {name}", { name: row.name })}
                    confirm={t(
                      "Delete {name}? Its subject mappings and chapters will also be deleted.",
                      { name: row.name },
                    )}
                  >
                    <Trash2 />
                  </ActionForm>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
