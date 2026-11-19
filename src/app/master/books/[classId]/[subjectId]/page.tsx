import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  FileText,
  Pencil,
  Plus,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import type { MessageKey } from "@/i18n/translate";
import {
  createBook,
  deleteBook,
  updateBook,
} from "@/lib/book-actions";
import { db } from "@/lib/db";
import { deleteClass, deleteSubject, setClassSubject } from "@/lib/master-actions";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";
import { bookAiReadiness } from "@/lib/books/readiness";

type Params = { params: Promise<{ classId: string; subjectId: string }> };

const LANGUAGES = [
  { value: "BN", label: "Bangla" },
  { value: "EN", label: "English" },
  { value: "MIXED", label: "Mixed" },
] as const satisfies ReadonlyArray<{
  value: string;
  label: MessageKey;
}>;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const t = await getT();
  const { classId, subjectId } = await params;
  const mapping = await db.classSubject.findUnique({
    where: { classId_subjectId: { classId, subjectId } },
    select: {
      class: { select: { name: true } },
      subject: { select: { name: true } },
    },
  });
  return {
    title: mapping
      ? t("{className} {subjectName} books", {
          className: mapping.class.name,
          subjectName: mapping.subject.name,
        })
      : t("Books"),
  };
}

export default async function SubjectBooksPage({ params }: Params) {
  const t = await getT();
  await requireMasterAccess(PERMISSIONS.bookView);
  const { classId, subjectId } = await params;

  const [classroom, subject] = await Promise.all([
    db.class.findUnique({ where: { id: classId }, select: { id: true, name: true, nameBn: true } }),
    db.subject.findUnique({
      where: { id: subjectId },
      select: { id: true, name: true, nameBn: true, code: true },
    }),
  ]);
  if (!classroom || !subject) notFound();

  const mapping = await db.classSubject.findUnique({
    where: { classId_subjectId: { classId, subjectId } },
    select: {
      id: true,
      isActive: true,
      books: {
        orderBy: { order: "asc" },
        select: {
          id: true,
          title: true,
          titleBn: true,
          version: true,
          language: true,
          status: true,
          pageCount: true,
          sourceSize: true,
          _count: { select: { chapters: true } },
          chapters: { select: { _count: { select: { pages: true } } } },
        },
      },
    },
  });

  const readiness = await bookAiReadiness();
  const books = mapping?.books ?? [];
  const contentCount = (book: (typeof books)[number]) =>
    book.chapters.reduce((sum, chapter) => sum + chapter._count.pages, 0);

  const newBookDialog = (triggerLabel: string, variant: "brand" | "outline") =>
    mapping ? (
      <ActionDialog
        trigger={
          <Button variant={variant}>
            {variant === "brand" ? <Upload /> : <Plus />}
            {triggerLabel}
          </Button>
        }
        title={t("New book — {className} {subjectName}", {
          className: classroom.name,
          subjectName: subject.name,
        })}
        description={t("Name the version first. You can upload its PDF on the next screen.")}
        action={createBook}
        submitLabel={t("Create and upload")}
        wide
      >
        <input type="hidden" name="classSubjectId" value={mapping.id} />
        <FormGrid>
          <Field label={t("Book title")}>
            <Input name="title" required defaultValue={subject.name} />
          </Field>
          <Field label={t("Bengali title")} hint={t("Shown to institutions when set.")}>
            <Input name="titleBn" defaultValue={subject.nameBn} />
          </Field>
          <Field label={t("Version")} hint={t("For example “Bangla version” or “English version”.")}>
            <Input name="version" required placeholder={t("Bangla version")} />
          </Field>
          <Field label={t("Language")}>
            <select
              name="language"
              defaultValue="BN"
              className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
            >
              {LANGUAGES.map((item) => (
                <option key={item.value} value={item.value}>
                  {t(item.label)}
                </option>
              ))}
            </select>
          </Field>
        </FormGrid>
        <div className="rounded-2xl bg-surface px-4 py-3 text-sm">
          {readiness.ok ? (
            readiness.capability === "image" ? (
              <p>
                <span className="font-medium">{readiness.model}</span>{" "}
                {t("reads page images, so headings and bold text are preserved.")}
              </p>
            ) : (
              <p className="text-[#7a4a00]">
                <span className="font-medium">{readiness.model}</span>{" "}
                {t("cannot read image input, so extraction is blocked. Pick an image-capable model in Settings before extracting.")}
              </p>
            )
          ) : (
            <p className="text-[#7a4a00]">
              {t("No AI provider is configured yet: {error}", {
                error: t.text(readiness.error ?? ""),
              })}
            </p>
          )}
        </div>
      </ActionDialog>
    ) : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href={`/master/books/${classroom.id}`}
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {classroom.name}
        </Link>
        <PageHeader
          title={`${subject.name} — ${classroom.name}`}
          description={`${subject.nameBn} · ${subject.code}. ${t("Each version is its own book with its own chapters and text.")}`}
          actions={books.length > 0 ? newBookDialog(t("New version"), "brand") : null}
        />
      </div>

      {!mapping ? (
        <EmptyState
          icon={BookOpen}
          title={t("This subject is not mapped to the class")}
          description={t("Map it first, then upload the textbook PDF to start extraction.")}
          action={
            <ActionForm
              action={setClassSubject}
              values={{ classId: classroom.id, subjectId: subject.id, active: "true" }}
              variant="brand"
            >
              {t("Map subject to class")}
            </ActionForm>
          }
        />
      ) : books.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={t("No textbook yet")}
          description={t("Name a version, upload the PDF, and the AI will find the table of contents, create the chapters and extract the text.")}
          action={newBookDialog(t("Upload PDF"), "brand")}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {books.map((book) => (
            <Card key={book.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">{book.title}</h2>
                  <Badge variant={book.status === "PUBLISHED" ? "success" : "warning"}>
                    {book.status === "PUBLISHED" ? t("Published") : t("Draft")}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  {book.version}
                  {book.titleBn ? ` · ${book.titleBn}` : ""} ·{" "}
                  {t.text(
                    LANGUAGES.find((item) => item.value === book.language)?.label ??
                      book.language,
                  )}
                </p>
                <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>{t("{count} chapters", { count: book._count.chapters })}</span>
                  <span>{t("{count} pages", { count: contentCount(book) })}</span>
                  <span>
                    {book.pageCount
                      ? t("{count} PDF pages", { count: book.pageCount })
                      : t("No PDF uploaded")}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link href={`/master/books/${classroom.id}/${subject.id}/${book.id}`}>
                    {t("Open")}
                  </Link>
                </Button>
                <ActionDialog
                  trigger={
                    <Button variant="ghost" size="sm">
                      <Pencil />
                      {t("Edit")}
                    </Button>
                  }
                  title={t("Edit {name}", { name: book.title })}
                  action={updateBook}
                >
                  <input type="hidden" name="bookId" value={book.id} />
                  <FormGrid>
                    <Field label={t("Book title")}>
                      <Input name="title" required defaultValue={book.title} />
                    </Field>
                    <Field label={t("Bengali title")}>
                      <Input name="titleBn" defaultValue={book.titleBn ?? ""} />
                    </Field>
                    <Field label={t("Version")}>
                      <Input name="version" required defaultValue={book.version} />
                    </Field>
                    <Field label={t("Language")}>
                      <select
                        name="language"
                        defaultValue={book.language}
                        className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
                      >
                        {LANGUAGES.map((item) => (
                          <option key={item.value} value={item.value}>
                            {t(item.label)}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </FormGrid>
                </ActionDialog>
                {book.status === "PUBLISHED" ? null : (
                  <ActionForm
                    action={deleteBook}
                    values={{ bookId: book.id }}
                    confirm={t("Delete the draft version “{version}” and everything in it?", { version: book.version })}
                    variant="ghost"
                  >
                    {t("Delete")}
                  </ActionForm>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card className="gap-4 border border-[#f0d9d9] p-5">
        <div className="flex items-center gap-2">
          <TriangleAlert className="size-4 text-[#a11212]" />
          <h2 className="text-lg font-medium">{t("Delete this class or subject")}</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          {t("Both are shared with question tagging and papers, so they can only be removed when nothing references them. This cannot be undone.")}
        </p>
        <div className="flex flex-wrap gap-2">
          <ActionForm
            action={deleteSubject}
            values={{ subjectId: subject.id }}
            confirm={t("Delete the subject “{name}” from the whole platform?", { name: subject.name })}
            variant="outline"
          >
            {t("Delete subject")}
          </ActionForm>
          <ActionForm
            action={deleteClass}
            values={{ classId: classroom.id }}
            confirm={t("Delete the class “{name}” from the whole platform?", { name: classroom.name })}
            variant="outline"
          >
            {t("Delete class")}
          </ActionForm>
        </div>
      </Card>
    </div>
  );
}
