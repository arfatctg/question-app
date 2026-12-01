"use client";

import * as React from "react";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/client";
import { SECTION_SHAPES, type SectionTypeOption } from "@/lib/group-kinds";

export type TaxonomyClassroom = {
  id: string;
  name: string;
  nameBn: string;
  level: number;
  subjects: { id: string; name: string; nameBn: string }[];
};

function targetKey(classId: string, subjectId: string) {
  return `${classId}:${subjectId}`;
}

export function SectionTypeFields({
  classrooms,
  row,
}: {
  classrooms: TaxonomyClassroom[];
  row?: SectionTypeOption;
}) {
  const t = useT();
  const [selected, setSelected] = React.useState<Set<string>>(() => {
    if (row) {
      return new Set(
        row.targets.map((target) => targetKey(target.classId, target.subjectId)),
      );
    }
    const initial = new Set<string>();
    for (const classroom of classrooms) {
      const bangla = classroom.subjects.find(
        (subject) => subject.name === "Bangla",
      );
      if (bangla) initial.add(targetKey(classroom.id, bangla.id));
    }
    return initial;
  });

  function toggle(key: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function toggleClass(classroom: TaxonomyClassroom, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const subject of classroom.subjects) {
        next.delete(targetKey(classroom.id, subject.id));
      }
      if (on) {
        const preferred =
          classroom.subjects.find((subject) => subject.name === "Bangla") ??
          classroom.subjects[0];
        if (preferred) next.add(targetKey(classroom.id, preferred.id));
      }
      return next;
    });
  }

  return (
    <>
      {row ? (
        <input type="hidden" name="sectionTypeId" value={row.id} />
      ) : null}
      <FormGrid>
        <Field
          label={t("English name")}
          htmlFor={row ? `slabel-${row.id}` : "slabel"}
        >
          <Input
            id={row ? `slabel-${row.id}` : "slabel"}
            name="label"
            defaultValue={row?.label}
            placeholder={t("Word meaning")}
            required
          />
        </Field>
        <Field
          label={t("Bangla name")}
          htmlFor={row ? `slabelBn-${row.id}` : "slabelBn"}
        >
          <Input
            id={row ? `slabelBn-${row.id}` : "slabelBn"}
            name="labelBn"
            defaultValue={row?.labelBn}
            placeholder="শব্দার্থ"
            className="font-bengali"
            required
          />
        </Field>
      </FormGrid>
      {row ? (
        <p className="text-xs text-muted-foreground">
          {t("Key")}: <span className="font-mono">{row.key}</span> —{" "}
          {t("cannot change after the section type is created.")}
        </p>
      ) : (
        <Field
          label={t("Key (optional)")}
          htmlFor="skey"
          hint={t("Letters, digits and underscores. Filled from the English name when left blank.")}
        >
          <Input id="skey" name="key" placeholder="word_meaning" />
        </Field>
      )}
      <Field
        label={t("Instruction (English)")}
        htmlFor={row ? `sins-${row.id}` : "sins"}
      >
        <Textarea
          id={row ? `sins-${row.id}` : "sins"}
          name="instruction"
          defaultValue={row?.instruction}
          placeholder={t("Write the meaning of the following words:")}
          rows={2}
          required
        />
      </Field>
      <Field
        label={t("Instruction (Bangla)")}
        htmlFor={row ? `sinsBn-${row.id}` : "sinsBn"}
      >
        <Textarea
          id={row ? `sinsBn-${row.id}` : "sinsBn"}
          name="instructionBn"
          defaultValue={row?.instructionBn}
          placeholder="নিচের শব্দগুলোর অর্থ লিখ:"
          className="font-bengali"
          rows={2}
          required
        />
      </Field>
      <FormGrid>
        <Field label={t("Prints as")} htmlFor={row ? `sshape-${row.id}` : "sshape"}>
          <Select name="shape" defaultValue={row?.shape ?? "pair"}>
            <SelectTrigger id={row ? `sshape-${row.id}` : "sshape"}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SECTION_SHAPES.map((shape) => (
                <SelectItem key={shape.value} value={shape.value}>
                  {t.text(shape.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field
          label={t("Default marks")}
          htmlFor={row ? `smarks-${row.id}` : "smarks"}
          hint={t("Fills a new question's marks, and is the per-item mark in primary papers.")}
        >
          <Input
            id={row ? `smarks-${row.id}` : "smarks"}
            name="perItemMarks"
            type="number"
            min={0.5}
            max={100}
            step={0.5}
            defaultValue={row?.perItemMarks ?? 1}
            required
          />
        </Field>
        <Field
          label={t("Answer any (default)")}
          htmlFor={row ? `schoose-${row.id}` : "schoose"}
          hint={t("How many items students answer. Authors can change it per section.")}
        >
          <Input
            id={row ? `schoose-${row.id}` : "schoose"}
            name="defaultChoose"
            type="number"
            min={1}
            max={100}
            defaultValue={row?.defaultChoose ?? 1}
            required
          />
        </Field>
        <Field label={t("Order")} htmlFor={row ? `sorder-${row.id}` : "sorder"}>
          <Input
            id={row ? `sorder-${row.id}` : "sorder"}
            name="order"
            type="number"
            min={0}
            max={9999}
            defaultValue={row?.order ?? 0}
          />
        </Field>
      </FormGrid>
      <Field
        label={t("Classes and subjects")}
        hint={t("The section type is offered for these class and subject pairs.")}
      >
        <div className="flex flex-col gap-2">
          {classrooms.map((classroom) => {
            const checkedCount = classroom.subjects.filter((subject) =>
              selected.has(targetKey(classroom.id, subject.id)),
            ).length;
            return (
              <div
                key={classroom.id}
                className="rounded-2xl border border-border/60 p-3"
              >
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={checkedCount > 0}
                    onChange={(event) =>
                      toggleClass(classroom, event.target.checked)
                    }
                    className="size-4 accent-primary"
                  />
                  <span className="font-bengali">{classroom.nameBn}</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {classroom.name}
                  </span>
                </label>
                {classroom.subjects.length === 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t("No subjects are linked to this class.")}
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 pl-6">
                    {classroom.subjects.map((subject) => {
                      const key = targetKey(classroom.id, subject.id);
                      return (
                        <label
                          key={subject.id}
                          className="flex items-center gap-1.5 text-sm"
                        >
                          <input
                            type="checkbox"
                            name="targets"
                            value={key}
                            checked={selected.has(key)}
                            onChange={(event) =>
                              toggle(key, event.target.checked)
                            }
                            className="size-3.5 accent-primary"
                          />
                          <span className="font-bengali">{subject.nameBn}</span>
                          <span className="text-xs text-muted-foreground">
                            {subject.name}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
                {checkedCount === 0 ? (
                  <p className="mt-1.5 pl-6 text-xs text-muted-foreground">
                    {t("Tick at least one subject to offer it for this class.")}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("Pick at least one class and subject.")}
        </p>
      </Field>
      <Field label={t("Status")} htmlFor={row ? `sactive-${row.id}` : "sactive"}>
        <Select name="isActive" defaultValue={String(row?.isActive ?? true)}>
          <SelectTrigger id={row ? `sactive-${row.id}` : "sactive"}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="true">{t("Active")}</SelectItem>
            <SelectItem value="false">{t("Disabled")}</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </>
  );
}
