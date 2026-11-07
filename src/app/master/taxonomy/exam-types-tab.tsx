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
import { db } from "@/lib/db";
import { createExamType, toggleExamType, updateExamType } from "@/lib/master-actions";

export async function ExamTypesTab() {
  const examTypes = await db.examType.findMany({
    orderBy: [{ order: "asc" }, { name: "asc" }],
    select: {
      id: true,
      code: true,
      name: true,
      nameBn: true,
      order: true,
      isActive: true,
      _count: { select: { exams: true } },
    },
  });

  return (
    <Card className="gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-medium">Exam types</h2>
          <p className="text-sm text-muted-foreground">
            What kind of exam a paper is for — first term, annual, model test and so on.
          </p>
        </div>
        <ActionDialog
          trigger={
            <Button>
              <Plus />
              Add exam type
            </Button>
          }
          title="Add an exam type"
          action={createExamType}
          submitLabel="Add exam type"
        >
          <FormGrid>
            <Field label="English name" htmlFor="exam-name">
              <Input id="exam-name" name="name" placeholder="Half yearly" required />
            </Field>
            <Field label="Bangla name" htmlFor="exam-name-bn">
              <Input
                id="exam-name-bn"
                name="nameBn"
                placeholder="অর্ধবার্ষিক"
                className="font-bengali"
              />
            </Field>
          </FormGrid>
        </ActionDialog>
      </div>

      {examTypes.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">
          No exam types yet. Add the ones your institutions run so papers can be
          labelled.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-16">#</TableHead>
              <TableHead>Exam type</TableHead>
              <TableHead>Code</TableHead>
              <TableHead>Exams</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {examTypes.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="tabular-nums">{row.order}</TableCell>
                <TableCell>
                  <p className="font-medium">{row.name}</p>
                  {row.nameBn ? (
                    <p className="font-bengali text-xs text-muted-foreground">
                      {row.nameBn}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="font-mono text-xs">{row.code}</TableCell>
                <TableCell className="tabular-nums">{row._count.exams}</TableCell>
                <TableCell>
                  <Badge variant={row.isActive ? "success" : "muted"}>
                    {row.isActive ? "Active" : "Disabled"}
                  </Badge>
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <ActionDialog
                      trigger={
                        <Button variant="ghost" size="sm">
                          <Pencil />
                          Edit
                        </Button>
                      }
                      title={`Edit ${row.name}`}
                      action={updateExamType}
                      submitLabel="Save exam type"
                    >
                      <input type="hidden" name="examTypeId" value={row.id} />
                      <FormGrid>
                        <Field label="English name" htmlFor={`ename-${row.id}`}>
                          <Input
                            id={`ename-${row.id}`}
                            name="name"
                            defaultValue={row.name}
                            required
                          />
                        </Field>
                        <Field label="Bangla name" htmlFor={`enameBn-${row.id}`}>
                          <Input
                            id={`enameBn-${row.id}`}
                            name="nameBn"
                            defaultValue={row.nameBn ?? ""}
                            className="font-bengali"
                          />
                        </Field>
                      </FormGrid>
                    </ActionDialog>
                    <ActionForm
                      action={toggleExamType}
                      values={{ examTypeId: row.id }}
                      variant="ghost"
                      confirm={
                        row.isActive
                          ? `Disable ${row.name}? Existing exams keep it, but it can no longer be chosen.`
                          : undefined
                      }
                    >
                      {row.isActive ? "Disable" : "Enable"}
                    </ActionForm>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}
