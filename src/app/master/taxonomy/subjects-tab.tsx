import { Plus } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { createSubject } from "@/lib/master-actions";
import { SubjectsTable } from "./subjects-table";

export async function SubjectsTab() {
  const t = await getT();
  const subjects = await db.subject.findMany({
    orderBy: [{ order: "asc" }, { name: "asc" }],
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

      <SubjectsTable initialRows={subjects} />
    </Card>
  );
}
