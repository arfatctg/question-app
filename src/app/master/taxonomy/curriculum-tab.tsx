import { ChevronDown, ChevronUp, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { CurriculumImportDialog } from "@/components/master/curriculum-import-dialog";
import { ClassSubjectCodeForm } from "./class-subject-code-form";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import {
  createChapter,
  createLesson,
  deleteChapter,
  deleteLesson,
  moveChapter,
  setClassSubject,
  updateChapter,
  updateLesson,
} from "@/lib/master-actions";
import { resolveClassSubject } from "@/lib/taxonomy-alias";

export async function CurriculumTab({
  classId,
  subjectId,
}: {
  classId?: string;
  subjectId?: string;
}) {
  const t = await getT();
  const [classes, subjects] = await Promise.all([
    db.class.findMany({
      orderBy: { level: "asc" },
      select: {
        id: true,
        name: true,
        nameBn: true,
        isActive: true,
        curriculumClassId: true,
        curriculumOwner: { select: { name: true } },
      },
    }),
    db.subject.findMany({
      orderBy: [{ order: "asc" }, { name: "asc" }],
      select: { id: true, name: true, nameBn: true, isActive: true },
    }),
  ]);

  const selectedClass =
    classes.find((item) => item.id === classId) ?? classes[0] ?? null;
  const selectedSubject =
    subjects.find((item) => item.id === subjectId) ?? subjects[0] ?? null;

  if (!selectedClass || !selectedSubject) {
    return (
      <Card className="gap-2 p-5">
        <h2 className="text-xl font-medium">{t("Curriculum")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("Add at least one class and one subject before building chapters.")}
        </p>
      </Card>
    );
  }

  // An alias class reads the owner's mapping and chapters; only the owner's
  // copy can be edited.
  const sharedOwner = selectedClass.curriculumOwner?.name ?? null;
  const mapping = await resolveClassSubject(
    selectedClass.id,
    selectedSubject.id,
  );

  const chapters = mapping
    ? await db.chapter.findMany({
        where: { classSubjectId: mapping.id },
        orderBy: { order: "asc" },
        select: {
          id: true,
          title: true,
          titleBn: true,
          order: true,
          _count: { select: { questions: true, lessons: true } },
          lessons: {
            orderBy: { order: "asc" },
            select: {
              id: true,
              title: true,
              titleBn: true,
              order: true,
              _count: { select: { questions: true } },
            },
          },
        },
      })
    : [];

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-4 p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-medium">{t("Curriculum")}</h2>
            <p className="text-sm text-muted-foreground">
              {t("Map a subject to a class, then build its chapters and lessons.")}
            </p>
          </div>
          <form
            method="get"
            action="/master/taxonomy"
            className="flex flex-wrap items-end gap-2"
          >
            <input type="hidden" name="tab" value="curriculum" />
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("Class")}
              <select
                name="classId"
                defaultValue={selectedClass.id}
                className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
              >
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {item.isActive ? "" : ` ${t("(disabled)")}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("Subject")}
              <select
                name="subjectId"
                defaultValue={selectedSubject.id}
                className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
              >
                {subjects.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {item.isActive ? "" : ` ${t("(disabled)")}`}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" variant="outline">
              {t("Open")}
            </Button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface px-4 py-3">
          <Badge variant={mapping?.isActive ? "success" : mapping ? "warning" : "muted"}>
            {mapping?.isActive
              ? t("Mapped")
              : mapping
                ? t("Mapped, disabled")
                : t("Not mapped")}
          </Badge>
          <p className="min-w-0 flex-1 text-sm">
            {selectedClass.name} · {selectedSubject.name}
            {sharedOwner
              ? mapping
                ? t.plural(chapters.length, {
                    one: " — uses {name}'s curriculum, {count} chapter",
                    other: " — uses {name}'s curriculum, {count} chapters",
                  }, { name: sharedOwner })
                : t(" — uses {name}'s curriculum; map this subject on {name}", { name: sharedOwner })
              : mapping
                ? t.plural(chapters.length, {
                    one: " — {count} chapter",
                    other: " — {count} chapters",
                  })
                : t(" — pick a subject for this class to start its syllabus")}
          </p>
          {sharedOwner ? (
            <p className="text-sm text-muted-foreground">
              {t("Chapters and lessons are edited on {name}.", { name: sharedOwner })}
            </p>
          ) : mapping ? (
            <div className="flex flex-wrap items-center gap-2">
              <ClassSubjectCodeForm
                classSubjectId={mapping.id}
                initialCode={mapping.subjectCode}
              />
              <ActionForm
                action={setClassSubject}
                values={{
                  classId: selectedClass.id,
                  subjectId: selectedSubject.id,
                  active: String(!mapping.isActive),
                }}
                variant="outline"
                confirm={
                  mapping.isActive
                    ? t("Disable this subject for the class? Chapters and questions are kept.")
                    : undefined
                }
              >
                {mapping.isActive ? t("Disable mapping") : t("Enable mapping")}
              </ActionForm>
            </div>
          ) : (
            <ActionForm
              action={setClassSubject}
              values={{
                classId: selectedClass.id,
                subjectId: selectedSubject.id,
                active: "true",
              }}
              variant="brand"
            >
              {t("Map subject to class")}
            </ActionForm>
          )}
        </div>
      </Card>

      {mapping ? (
        <Card className="gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-medium">{t("Chapters")}</h3>
            {sharedOwner ? null : (
              <div className="flex flex-wrap items-center gap-2">
                <CurriculumImportDialog
                  classSubjectId={mapping.id}
                  className={selectedClass.name}
                  subjectName={selectedSubject.name}
                  existingTitles={chapters.map((chapter) => chapter.title)}
                />
                <ActionDialog
                  trigger={
                    <Button>
                      <Plus />
                      {t("Add chapter")}
                    </Button>
                  }
                  title={t("Add a chapter to {className} {subjectName}", {
                    className: selectedClass.name,
                    subjectName: selectedSubject.name,
                  })}
                  action={createChapter}
                  submitLabel={t("Add chapter")}
                >
                  <input type="hidden" name="classSubjectId" value={mapping.id} />
                  <FormGrid>
                    <Field label={t("English title")} htmlFor="chapter-title">
                      <Input id="chapter-title" name="title" placeholder={t("Chapter 1")} required />
                    </Field>
                    <Field label={t("Bangla title")} htmlFor="chapter-title-bn">
                      <Input
                        id="chapter-title-bn"
                        name="titleBn"
                        placeholder="প্রথম অধ্যায়"
                        className="font-bengali"
                      />
                    </Field>
                  </FormGrid>
                </ActionDialog>
              </div>
            )}
          </div>

          {chapters.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              {t("No chapters yet. Add the first one to start the syllabus.")}
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {chapters.map((chapter, index) => (
                <div
                  key={chapter.id}
                  className="rounded-2xl border border-border/70 bg-surface/50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {t("Chapter {number}", { number: index + 1 })}
                      </p>
                      <p className="font-medium">{chapter.title}</p>
                      {chapter.titleBn ? (
                        <p className="font-bengali text-xs text-muted-foreground">
                          {chapter.titleBn}
                        </p>
                      ) : null}
                      <div className="mt-1 flex flex-wrap gap-1">
                        <Badge variant="muted">
                          {t.plural(chapter._count.lessons, {
                            one: "{count} lesson",
                            other: "{count} lessons",
                          })}
                        </Badge>
                        <Badge variant="muted">
                          {t.plural(chapter._count.questions, {
                            one: "{count} question",
                            other: "{count} questions",
                          })}
                        </Badge>
                      </div>
                    </div>
                    {sharedOwner ? null : (
                      <div className="flex items-center gap-1">
                        <ActionForm
                          action={moveChapter}
                          values={{ chapterId: chapter.id, direction: "up" }}
                          variant="ghost"
                          disabled={index === 0}
                        >
                          <ChevronUp />
                          <span className="sr-only">{t("Move up")}</span>
                        </ActionForm>
                        <ActionForm
                          action={moveChapter}
                          values={{ chapterId: chapter.id, direction: "down" }}
                          variant="ghost"
                          disabled={index === chapters.length - 1}
                        >
                          <ChevronDown />
                          <span className="sr-only">{t("Move down")}</span>
                        </ActionForm>
                        <ActionDialog
                          trigger={
                            <Button variant="ghost" size="sm">
                              <Pencil />
                              {t("Rename")}
                            </Button>
                          }
                          title={t("Rename “{title}”", { title: chapter.title })}
                          action={updateChapter}
                          submitLabel={t("Save chapter")}
                        >
                          <input type="hidden" name="chapterId" value={chapter.id} />
                          <FormGrid>
                            <Field label={t("English title")} htmlFor={`ct-${chapter.id}`}>
                              <Input
                                id={`ct-${chapter.id}`}
                                name="title"
                                defaultValue={chapter.title}
                                required
                              />
                            </Field>
                            <Field label={t("Bangla title")} htmlFor={`ctbn-${chapter.id}`}>
                              <Input
                                id={`ctbn-${chapter.id}`}
                                name="titleBn"
                                defaultValue={chapter.titleBn ?? ""}
                                className="font-bengali"
                              />
                            </Field>
                          </FormGrid>
                        </ActionDialog>
                        {chapter._count.questions === 0 ? (
                          <ActionForm
                            action={deleteChapter}
                            values={{ chapterId: chapter.id }}
                            variant="ghost"
                            confirm={t.plural(chapter._count.lessons, {
                              one: "Delete “{title}” and its {count} lesson? This cannot be undone.",
                              other: "Delete “{title}” and its {count} lessons? This cannot be undone.",
                            }, { title: chapter.title })}
                          >
                            <Trash2 />
                            <span className="sr-only">{t("Delete chapter")}</span>
                          </ActionForm>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div className="mt-3 rounded-xl bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        {t("Lessons")}
                      </p>
                      {sharedOwner ? null : (
                        <ActionDialog
                          trigger={
                            <Button variant="ghost" size="sm">
                              <Plus />
                              {t("Add lesson")}
                            </Button>
                          }
                          title={t("Add a lesson to “{title}”", { title: chapter.title })}
                          action={createLesson}
                          submitLabel={t("Add lesson")}
                        >
                          <input type="hidden" name="chapterId" value={chapter.id} />
                          <FormGrid>
                            <Field label={t("English title")} htmlFor={`lt-${chapter.id}`}>
                              <Input
                                id={`lt-${chapter.id}`}
                                name="title"
                                placeholder={t("Lesson 1")}
                                required
                              />
                            </Field>
                            <Field label={t("Bangla title")} htmlFor={`ltbn-${chapter.id}`}>
                              <Input
                                id={`ltbn-${chapter.id}`}
                                name="titleBn"
                                className="font-bengali"
                              />
                            </Field>
                          </FormGrid>
                        </ActionDialog>
                      )}
                    </div>

                    {chapter.lessons.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {t("No lessons yet.")}
                      </p>
                    ) : (
                      <ul className="mt-2 flex flex-col divide-y divide-border/60">
                        {chapter.lessons.map((lesson) => (
                          <li
                            key={lesson.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2"
                          >
                            <div className="min-w-0">
                              <p className="text-sm">
                                <span className="mr-2 text-xs text-muted-foreground tabular-nums">
                                  {lesson.order}.
                                </span>
                                {lesson.title}
                              </p>
                              {lesson.titleBn ? (
                                <p className="font-bengali text-xs text-muted-foreground">
                                  {lesson.titleBn}
                                </p>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-1">
                              <span className="mr-1 text-xs text-muted-foreground tabular-nums">
                                {t("{count} q", { count: lesson._count.questions })}
                              </span>
                              {sharedOwner ? null : (
                                <ActionDialog
                                  trigger={
                                    <Button variant="ghost" size="sm">
                                      <Pencil />
                                      <span className="sr-only">{t("Rename lesson")}</span>
                                    </Button>
                                  }
                                  title={t("Rename “{title}”", { title: lesson.title })}
                                  action={updateLesson}
                                  submitLabel={t("Save lesson")}
                                >
                                  <input type="hidden" name="lessonId" value={lesson.id} />
                                  <FormGrid>
                                    <Field
                                      label={t("English title")}
                                      htmlFor={`ltitle-${lesson.id}`}
                                    >
                                      <Input
                                        id={`ltitle-${lesson.id}`}
                                        name="title"
                                        defaultValue={lesson.title}
                                        required
                                      />
                                    </Field>
                                    <Field
                                      label={t("Bangla title")}
                                      htmlFor={`ltitlebn-${lesson.id}`}
                                    >
                                      <Input
                                        id={`ltitlebn-${lesson.id}`}
                                        name="titleBn"
                                        defaultValue={lesson.titleBn ?? ""}
                                        className="font-bengali"
                                      />
                                    </Field>
                                  </FormGrid>
                                </ActionDialog>
                              )}
                              {!sharedOwner && lesson._count.questions === 0 ? (
                                <ActionForm
                                  action={deleteLesson}
                                  values={{ lessonId: lesson.id }}
                                  variant="ghost"
                                  confirm={t("Delete the lesson “{title}”?", { title: lesson.title })}
                                >
                                  <Trash2 />
                                  <span className="sr-only">{t("Delete lesson")}</span>
                                </ActionForm>
                              ) : null}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}
