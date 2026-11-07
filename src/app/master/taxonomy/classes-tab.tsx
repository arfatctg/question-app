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
import { createClass, toggleClass, updateClass } from "@/lib/master-actions";

export async function ClassesTab() {
  const classes = await db.class.findMany({
    orderBy: { level: "asc" },
    select: {
      id: true,
      name: true,
      nameBn: true,
      level: true,
      isActive: true,
      _count: { select: { subjects: true, questions: true } },
    },
  });

  return (
    <Card className="gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-medium">Classes</h2>
          <p className="text-sm text-muted-foreground">
            The shared class ladder every institution builds its question bank on.
          </p>
        </div>
        <ActionDialog
          trigger={
            <Button>
              <Plus />
              Add class
            </Button>
          }
          title="Add a class"
          action={createClass}
          submitLabel="Add class"
        >
          <FormGrid>
            <Field label="English name" htmlFor="class-name">
              <Input id="class-name" name="name" placeholder="Class 6" required />
            </Field>
            <Field label="Bangla name" htmlFor="class-name-bn">
              <Input id="class-name-bn" name="nameBn" placeholder="ষষ্ঠ শ্রেণি" required />
            </Field>
            <Field label="Level" htmlFor="class-level" hint="1–20, unique. Drives ordering.">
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
            <TableHead className="w-16">Level</TableHead>
            <TableHead>Class</TableHead>
            <TableHead>Subjects</TableHead>
            <TableHead>Questions</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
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
                    action={updateClass}
                    submitLabel="Save class"
                  >
                    <input type="hidden" name="classId" value={row.id} />
                    <FormGrid>
                      <Field label="English name" htmlFor={`name-${row.id}`}>
                        <Input
                          id={`name-${row.id}`}
                          name="name"
                          defaultValue={row.name}
                          required
                        />
                      </Field>
                      <Field label="Bangla name" htmlFor={`nameBn-${row.id}`}>
                        <Input
                          id={`nameBn-${row.id}`}
                          name="nameBn"
                          defaultValue={row.nameBn}
                          className="font-bengali"
                          required
                        />
                      </Field>
                      <Field label="Level" htmlFor={`level-${row.id}`}>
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
                    </FormGrid>
                  </ActionDialog>
                  <ActionForm
                    action={toggleClass}
                    values={{ classId: row.id }}
                    variant="ghost"
                    confirm={
                      row.isActive
                        ? `Disable ${row.name}? It stays in existing papers but disappears from pickers.`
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
