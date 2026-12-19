"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronUp,
  GripVertical,
  Pencil,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useT } from "@/i18n/client";
import {
  deleteSubject,
  moveSubject,
  reorderSubjects,
  toggleSubject,
  updateSubject,
} from "@/lib/master-actions";

export type SubjectRow = {
  id: string;
  name: string;
  nameBn: string;
  code: string;
  isActive: boolean;
  _count: { classes: number; questions: number };
};

export function SubjectsTable({ initialRows }: { initialRows: SubjectRow[] }) {
  const t = useT();
  const router = useRouter();
  const [rows, setRows] = React.useState<SubjectRow[]>(initialRows);
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [overId, setOverId] = React.useState<string | null>(null);
  const [savingOrder, setSavingOrder] = React.useState(false);

  React.useEffect(() => {
    setRows(initialRows);
  }, [initialRows]);

  async function handleDrop(targetId: string) {
    if (!dragId || dragId === targetId || savingOrder) {
      setDragId(null);
      setOverId(null);
      return;
    }
    const fromIndex = rows.findIndex((r) => r.id === dragId);
    const toIndex = rows.findIndex((r) => r.id === targetId);
    if (fromIndex === -1 || toIndex === -1) {
      setDragId(null);
      setOverId(null);
      return;
    }

    const next = [...rows];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    setRows(next);
    setDragId(null);
    setOverId(null);

    setSavingOrder(true);
    try {
      const res = await reorderSubjects(next.map((r) => r.id));
      if ("error" in res) {
        toast.error(res.error);
        setRows(initialRows);
        return;
      }
      toast.success(t("Subject moved."));
      router.refresh();
    } finally {
      setSavingOrder(false);
    }
  }

  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-10" />
          <TableHead>{t("Subject")}</TableHead>
          <TableHead>{t("Code")}</TableHead>
          <TableHead>{t("Classes")}</TableHead>
          <TableHead>{t("Questions")}</TableHead>
          <TableHead>{t("Status")}</TableHead>
          <TableHead className="text-right">{t("Actions")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, idx) => (
          <TableRow
            key={row.id}
            draggable={!savingOrder}
            onDragStart={() => setDragId(row.id)}
            onDragOver={(e) => {
              e.preventDefault();
              if (overId !== row.id) setOverId(row.id);
            }}
            onDragLeave={() => {
              if (overId === row.id) setOverId(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              void handleDrop(row.id);
            }}
            onDragEnd={() => {
              setDragId(null);
              setOverId(null);
            }}
            className={`${
              dragId === row.id ? "opacity-50" : ""
            } ${overId === row.id && dragId !== row.id ? "bg-surface/80" : ""}`}
          >
            <TableCell className="w-10 cursor-grab text-muted-foreground active:cursor-grabbing">
              <GripVertical className="size-4" />
            </TableCell>
            <TableCell>
              <p className="font-medium">{row.name}</p>
              <p className="font-bengali text-xs text-muted-foreground">
                {row.nameBn}
              </p>
            </TableCell>
            <TableCell className="font-mono text-xs">{row.code}</TableCell>
            <TableCell className="tabular-nums">{row._count.classes}</TableCell>
            <TableCell className="tabular-nums">
              {row._count.questions}
            </TableCell>
            <TableCell>
              <Badge variant={row.isActive ? "success" : "muted"}>
                {row.isActive ? t("Active") : t("Disabled")}
              </Badge>
            </TableCell>
            <TableCell>
              <div className="flex items-center justify-end gap-1">
                <ActionForm
                  action={moveSubject}
                  values={{ subjectId: row.id, direction: "up" }}
                  variant="ghost"
                  size="icon-sm"
                  disabled={idx === 0 || savingOrder}
                  aria-label={t("Move up")}
                >
                  <ChevronUp />
                </ActionForm>
                <ActionForm
                  action={moveSubject}
                  values={{ subjectId: row.id, direction: "down" }}
                  variant="ghost"
                  size="icon-sm"
                  disabled={idx === rows.length - 1 || savingOrder}
                  aria-label={t("Move down")}
                >
                  <ChevronDown />
                </ActionForm>
                <ActionDialog
                  trigger={
                    <Button variant="ghost" size="sm">
                      <Pencil />
                      {t("Edit")}
                    </Button>
                  }
                  title={t("Edit {name}", { name: row.name })}
                  description={t("Code {code} is fixed once created.", {
                    code: row.code,
                  })}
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
                      ? t(
                          "Disable {name}? It disappears from pickers but keeps its questions.",
                          { name: row.name },
                        )
                      : undefined
                  }
                >
                  {row.isActive ? t("Disable") : t("Enable")}
                </ActionForm>
                <ActionForm
                  action={deleteSubject}
                  values={{ subjectId: row.id }}
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("Delete {name}", { name: row.name })}
                  confirm={t(
                    "Delete {name}? Its class mappings and chapters will also be deleted.",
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
  );
}
