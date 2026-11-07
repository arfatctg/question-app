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
import { createSubject, toggleSubject, updateSubject } from "@/lib/master-actions";

export async function SubjectsTab() {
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
          <h2 className="text-xl font-medium">Subjects</h2>
          <p className="text-sm text-muted-foreground">
            Subjects are shared across classes and mapped to each class in the
            Curriculum tab.
          </p>
        </div>
        <ActionDialog
          trigger={
            <Button>
              <Plus />
              Add subject
            </Button>
          }
          title="Add a subject"
          action={createSubject}
          submitLabel="Add subject"
        >
          <FormGrid>
            <Field label="English name" htmlFor="subject-name">
              <Input id="subject-name" name="name" placeholder="Mathematics" required />
            </Field>
            <Field label="Bangla name" htmlFor="subject-name-bn">
              <Input
                id="subject-name-bn"
                name="nameBn"
                placeholder="গণিত"
                className="font-bengali"
                required
              />
            </Field>
            <Field
              label="Code"
              htmlFor="subject-code"
              hint="2–12 characters, uppercase. Used in paper codes."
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
            <TableHead>Subject</TableHead>
            <TableHead>Code</TableHead>
            <TableHead>Classes</TableHead>
            <TableHead>Questions</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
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
                    description={`Code ${row.code} is fixed once created.`}
                    action={updateSubject}
                    submitLabel="Save subject"
                  >
                    <input type="hidden" name="subjectId" value={row.id} />
                    <FormGrid>
                      <Field label="English name" htmlFor={`sname-${row.id}`}>
                        <Input
                          id={`sname-${row.id}`}
                          name="name"
                          defaultValue={row.name}
                          required
                        />
                      </Field>
                      <Field label="Bangla name" htmlFor={`snameBn-${row.id}`}>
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
                        ? `Disable ${row.name}? It disappears from pickers but keeps its questions.`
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
    </Card>
  );
}
