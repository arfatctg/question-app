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
import {
  ClassSubjectPicker,
  targetKey,
  type TaxonomyClassroom,
} from "./class-subject-picker";

export type { TaxonomyClassroom } from "./class-subject-picker";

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
        <Field
          label={t("How the group is numbered")}
          htmlFor={row ? `sdisplay-${row.id}` : "sdisplay"}
        >
          <Select
            name="defaultGroupDisplay"
            defaultValue={row?.defaultGroupDisplay ?? "list"}
          >
            <SelectTrigger id={row ? `sdisplay-${row.id}` : "sdisplay"}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="list">
                {t("Number each question separately")}
              </SelectItem>
              <SelectItem value="grouped">
                {t("One number for the whole group")}
              </SelectItem>
              <SelectItem value="inline">
                {t("Inline (comma-separated under one number)")}
              </SelectItem>
            </SelectContent>
          </Select>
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
        <ClassSubjectPicker
          classrooms={classrooms}
          selected={selected}
          onChange={setSelected}
          className="h-96"
        />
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
