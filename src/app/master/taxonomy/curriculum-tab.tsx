import Link from "next/link";
import { ChevronDown, ChevronUp, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { CurriculumImportDialog } from "@/components/master/curriculum-import-dialog";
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
import { ClassSubjectCodeForm } from "./class-subject-code-form";
import {
  CurriculumSubjectGrid,
  type CurriculumSubjectCardItem,
} from "./curriculum-subject-grid";

export async function CurriculumTab({
  classId,
  subjectId,
}: {
  classId?: string;
  subjectId?: string;
}) {
  const t = await getT();
  const [classes, subjects, allMappings] = await Promise.all([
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
    db.classSubject.findMany({
      select: {
        classId: true,
        subjectId: true,
        isActive: true,
        subjectCode: true,
        _count: { select: { chapters: true } },
      },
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

  // Index ClassSubject mappings by `${ownerClassId}:${subjectId}`
  const mappingIndex = new Map<
    string,
    { isActive: boolean; subjectCode: string | null; chapterCount: number }
  >();
  for (const m of allMappings) {
    mappingIndex.set(`${m.classId}:${m.subjectId}`, {
      isActive: m.isActive,
      subjectCode: m.subjectCode,
      chapterCount: m._count.chapters,
    });
  }

  const selectedOwnerId = selectedClass.curriculumClassId ?? selectedClass.id;
  const subjectCards: CurriculumSubjectCardItem[] = subjects.map((sub) => {
    const m = mappingIndex.get(`${selectedOwnerId}:${sub.id}`);
    return {
      id: sub.id,
      name: sub.name,
      nameBn: sub.nameBn,
      subjectCode: m?.subjectCode ?? null,
      mapped: Boolean(m),
      enabled: Boolean(m?.isActive),
      chapterCount: m?.chapterCount ?? 0,
    };
  });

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
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
      {/* Left: Classes List */}
      <aside className="space-y-1 rounded-2xl border border-neutral-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.02)] lg:col-span-3">
        <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-400">
          {t("Classes")}
        </div>
        <div className="space-y-1">
          {classes.map((cls) => {
            const ownerId = cls.curriculumClassId ?? cls.id;
            const enabledCount = subjects.filter(
              (sub) => mappingIndex.get(`${ownerId}:${sub.id}`)?.isActive,
            ).length;
            const active = cls.id === selectedClass.id;
            return (
              <Link
                key={cls.id}
                href={`/master/taxonomy?tab=curriculum&classId=${encodeURIComponent(cls.id)}&subjectId=${encodeURIComponent(selectedSubject.id)}`}
                scroll={false}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                  active
                    ? "bg-neutral-950 font-semibold text-white"
                    : "text-neutral-700 hover:bg-neutral-100"
                }`}
              >
                <span className="truncate text-sm">
                  {cls.name}
                  {cls.isActive ? "" : ` ${t("(disabled)")}`}
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
                    active
                      ? "bg-white/15 text-white"
                      : "bg-neutral-100 text-neutral-500"
                  }`}
                >
                  {enabledCount}/{subjects.length}
                </span>
              </Link>
            );
          })}
        </div>
      </aside>

      {/* Right: Subjects Grid + Active Mapping + Chapters */}
      <div className="min-w-0 space-y-5 lg:col-span-9">
        <CurriculumSubjectGrid
          classId={selectedClass.id}
          className={selectedClass.name}
          selectedSubjectId={selectedSubject.id}
          subjects={subjectCards}
        />

        {/* Active Subject Mapping Bar */}
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] xl:flex-row xl:items-center">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  mapping?.isActive
                    ? "border border-emerald-200/70 bg-emerald-50 text-emerald-700"
                    : mapping
                      ? "border border-amber-200/70 bg-amber-50 text-amber-800"
                      : "bg-neutral-100 text-neutral-600"
                }`}
              >
                {mapping?.isActive
                  ? t("Mapped, active")
                  : mapping
                    ? t("Mapped, disabled")
                    : t("Unmapped")}
              </span>
              <h3 className="text-base font-bold text-neutral-900">
                {selectedClass.name} · {selectedSubject.name}
              </h3>
            </div>
            <p className="text-xs text-neutral-500">
              {sharedOwner
                ? mapping
                  ? t.plural(
                      chapters.length,
                      {
                        one: "Uses {name}'s curriculum · {count} chapter",
                        other: "Uses {name}'s curriculum · {count} chapters",
                      },
                      { name: sharedOwner },
                    )
                  : t(
                      "Uses {name}'s curriculum; map this subject on {name}.",
                      { name: sharedOwner },
                    )
                : mapping
                  ? t.plural(chapters.length, {
                      one: "{count} chapter",
                      other: "{count} chapters",
                    })
                  : t("Map this subject to start adding chapters and lessons.")}
            </p>
          </div>

          {sharedOwner ? (
            <p className="text-xs font-medium text-neutral-500">
              {t("Chapters and lessons are edited on {name}.", {
                name: sharedOwner,
              })}
            </p>
          ) : mapping ? (
            <div className="flex flex-wrap items-center gap-2.5">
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
                    ? t(
                        "Disable this subject for the class? Chapters and questions are kept.",
                      )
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
        </section>

        {/* Chapters & Lessons Card */}
        {mapping ? (
          <section className="space-y-4 rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-neutral-900">
                  {t("Chapters")}
                </h2>
                <p className="text-xs text-neutral-500">
                  {t.plural(chapters.length, {
                    one: "{count} chapter",
                    other: "{count} chapters",
                  })}
                </p>
              </div>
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
                      <Button className="rounded-xl bg-neutral-950 text-xs font-semibold text-white hover:bg-neutral-800">
                        <Plus className="h-3.5 w-3.5" />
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
                    <input
                      type="hidden"
                      name="classSubjectId"
                      value={mapping.id}
                    />
                    <FormGrid>
                      <Field label={t("English title")} htmlFor="chapter-title">
                        <Input
                          id="chapter-title"
                          name="title"
                          placeholder={t("Chapter 1")}
                          required
                        />
                      </Field>
                      <Field
                        label={t("Bangla title")}
                        htmlFor="chapter-title-bn"
                      >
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
              <p className="py-6 text-center text-sm text-neutral-500">
                {t("No chapters yet. Add the first one to start the syllabus.")}
              </p>
            ) : (
              <div className="relative max-h-[600px] space-y-2.5 overflow-y-auto pr-1">
                {chapters.map((chapter, index) => (
                  <div
                    key={chapter.id}
                    className="rounded-xl border border-neutral-200/80 bg-neutral-50/50 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400 tabular-nums">
                          {t("Chapter {number}", { number: index + 1 })}
                        </p>
                        <p className="text-sm font-bold text-neutral-900">
                          {chapter.title}
                        </p>
                        {chapter.titleBn ? (
                          <p className="font-bengali text-xs text-neutral-500">
                            {chapter.titleBn}
                          </p>
                        ) : null}
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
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
                            values={{
                              chapterId: chapter.id,
                              direction: "down",
                            }}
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
                            title={t("Rename “{title}”", {
                              title: chapter.title,
                            })}
                            action={updateChapter}
                            submitLabel={t("Save chapter")}
                          >
                            <input
                              type="hidden"
                              name="chapterId"
                              value={chapter.id}
                            />
                            <FormGrid>
                              <Field
                                label={t("English title")}
                                htmlFor={`ct-${chapter.id}`}
                              >
                                <Input
                                  id={`ct-${chapter.id}`}
                                  name="title"
                                  defaultValue={chapter.title}
                                  required
                                />
                              </Field>
                              <Field
                                label={t("Bangla title")}
                                htmlFor={`ctbn-${chapter.id}`}
                              >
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
                              confirm={t.plural(
                                chapter._count.lessons,
                                {
                                  one: "Delete “{title}” and its {count} lesson? This cannot be undone.",
                                  other:
                                    "Delete “{title}” and its {count} lessons? This cannot be undone.",
                                },
                                { title: chapter.title },
                              )}
                            >
                              <Trash2 />
                              <span className="sr-only">
                                {t("Delete chapter")}
                              </span>
                            </ActionForm>
                          ) : null}
                        </div>
                      )}
                    </div>

                    <div className="mt-3 rounded-xl border border-neutral-200/70 bg-white p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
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
                            title={t("Add a lesson to “{title}”", {
                              title: chapter.title,
                            })}
                            action={createLesson}
                            submitLabel={t("Add lesson")}
                          >
                            <input
                              type="hidden"
                              name="chapterId"
                              value={chapter.id}
                            />
                            <FormGrid>
                              <Field
                                label={t("English title")}
                                htmlFor={`lt-${chapter.id}`}
                              >
                                <Input
                                  id={`lt-${chapter.id}`}
                                  name="title"
                                  placeholder={t("Lesson 1")}
                                  required
                                />
                              </Field>
                              <Field
                                label={t("Bangla title")}
                                htmlFor={`ltbn-${chapter.id}`}
                              >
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
                        <p className="mt-2 text-xs text-neutral-400">
                          {t("No lessons yet.")}
                        </p>
                      ) : (
                        <ul className="mt-2 flex flex-col divide-y divide-neutral-100">
                          {chapter.lessons.map((lesson) => (
                            <li
                              key={lesson.id}
                              className="flex flex-wrap items-center justify-between gap-2 py-2"
                            >
                              <div className="min-w-0">
                                <p className="text-sm text-neutral-800">
                                  <span className="mr-2 text-xs text-neutral-400 tabular-nums">
                                    {lesson.order}.
                                  </span>
                                  {lesson.title}
                                </p>
                                {lesson.titleBn ? (
                                  <p className="font-bengali text-xs text-neutral-500">
                                    {lesson.titleBn}
                                  </p>
                                ) : null}
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="mr-1 text-xs text-neutral-400 tabular-nums">
                                  {t("{count} q", {
                                    count: lesson._count.questions,
                                  })}
                                </span>
                                {sharedOwner ? null : (
                                  <ActionDialog
                                    trigger={
                                      <Button variant="ghost" size="sm">
                                        <Pencil />
                                        <span className="sr-only">
                                          {t("Rename lesson")}
                                        </span>
                                      </Button>
                                    }
                                    title={t("Rename “{title}”", {
                                      title: lesson.title,
                                    })}
                                    action={updateLesson}
                                    submitLabel={t("Save lesson")}
                                  >
                                    <input
                                      type="hidden"
                                      name="lessonId"
                                      value={lesson.id}
                                    />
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
                                {!sharedOwner &&
                                lesson._count.questions === 0 ? (
                                  <ActionForm
                                    action={deleteLesson}
                                    values={{ lessonId: lesson.id }}
                                    variant="ghost"
                                    confirm={t("Delete the lesson “{title}”?", {
                                      title: lesson.title,
                                    })}
                                  >
                                    <Trash2 />
                                    <span className="sr-only">
                                      {t("Delete lesson")}
                                    </span>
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
          </section>
        ) : null}
      </div>
    </div>
  );
}
