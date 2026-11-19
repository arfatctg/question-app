import { Pencil, Plus } from "lucide-react";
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
import { createSubject, toggleSubject, updateSubject } from "@/lib/master-actions";

export async function SubjectsTab() {
  const t = await getT();
  const subjects = await db.subject.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      nameBn: true,
      code: true,
      isActive: true,
      _count: { select: { classes: true, questions: true } },
    },
  });

  return (
    <Card className="gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-medium">{t("Subjects")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Subjects are shared across classes and mapped to each class in the Curriculum tab.")}
          </p>
        </div>
        <ActionDialog
          trigger={
            <Button>
              <Plus />
              {t("Add subject")}
            </Button>
          }
          title={t("Add a subject")}
          action={createSubject}
          submitLabel={t("Add subject")}
        >
          <FormGrid>
            <Field label={t("English name")} htmlFor="subject-name">
              <Input id="subject-name" name="name" placeholder={t("Mathematics")} required />
            </Field>
            <Field label={t("Bangla name")} htmlFor="subject-name-bn">
              <Input
                id="subject-name-bn"
                name="nameBn"
                placeholder="গণিত"
                className="font-bengali"
                required
              />
            </Field>
            <Field
              label={t("Code")}
              htmlFor="subject-code"
              hint={t("2–12 characters, uppercase. Used in paper codes.")}
            >
              <Input
                id="subject-code"
                name="code"
                placeholder="MATH"
                maxLength={12}
                required
              />
            </Field>
          </FormGrid>
        </ActionDialog>
      </div>

      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>{t("Subject")}</TableHead>
            <TableHead>{t("Code")}</TableHead>
            <TableHead>{t("Classes")}</TableHead>
            <TableHead>{t("Questions")}</TableHead>
            <TableHead>{t("Status")}</TableHead>
            <TableHead className="text-right">{t("Actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {subjects.map((row) => (
            <TableRow key={row.id}>
              <TableCell>
                <p className="font-medium">{row.name}</p>
                <p className="font-bengali text-xs text-muted-foreground">
                  {row.nameBn}
                </p>
              </TableCell>
              <TableCell className="font-mono text-xs">{row.code}</TableCell>
              <TableCell className="tabular-nums">{row._count.classes}</TableCell>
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
                    description={t("Code {code} is fixed once created.", { code: row.code })}
                    action={updateSubject}
                    submitLabel={t("Save subject")}
                  >
                    <input type="hidden" name="subjectId" value={row.id} />
                    <FormGrid>
                      <Field label={t("English name")} htmlFor={`sname-${row.id}`}>
                        <Input
                          id={`sname-${row.id}`}
                          name="name"
                          defaultValue={row.name}
                          required
                        />
                      </Field>
                      <Field label={t("Bangla name")} htmlFor={`snameBn-${row.id}`}>
                        <Input
                          id={`snameBn-${row.id}`}
                          name="nameBn"
                          defaultValue={row.nameBn}
                          className="font-bengali"
                          required
                        />
                      </Field>
                    </FormGrid>
                  </ActionDialog>
                  <ActionForm
                    action={toggleSubject}
                    values={{ subjectId: row.id }}
                    variant="ghost"
                    confirm={
                      row.isActive
                        ? t("Disable {name}? It disappears from pickers but keeps its questions.", { name: row.name })
                        : undefined
                    }
                  >
                    {row.isActive ? t("Disable") : t("Enable")}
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
