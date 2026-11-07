import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { ChapterImageUpload } from "@/components/master/books/chapter-image-upload";
import { Field, FormGrid } from "@/components/master/form-fields";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  deleteBookContent,
  moveBookContent,
  saveBookContent,
} from "@/lib/book-actions";
import { sanitizeBookHtml } from "@/lib/books";
import { bookAiReadiness } from "@/lib/books/readiness";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

type Params = {
  params: Promise<{
    classId: string;
    subjectId: string;
    bookId: string;
    bookChapterId: string;
  }>;
};

const KINDS = [
  { value: "HEADING", label: "Heading" },
  { value: "SUBHEADING", label: "Subheading" },
  { value: "NORMAL", label: "Body text" },
  { value: "LIST_ITEM", label: "List item" },
] as const;

const KIND_STYLES: Record<string, string> = {
  HEADING: "text-xl font-semibold",
  SUBHEADING: "text-base font-semibold",
  NORMAL: "text-sm",
  LIST_ITEM: "text-sm pl-5 relative before:absolute before:left-1 before:content-['•']",
};

function kindLabel(kind: string) {
  return KINDS.find((item) => item.value === kind)?.label ?? "Body text";
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { bookChapterId } = await params;
  const chapter = await db.bookChapter.findUnique({
    where: { id: bookChapterId },
    select: { title: true },
  });
  return { title: chapter ? chapter.title : "Book contents" };
}

export default async function BookChapterPage({ params }: Params) {
  await requireMasterAccess(PERMISSIONS.bookView);
  const { classId, subjectId, bookId, bookChapterId } = await params;

  const chapter = await db.bookChapter.findUnique({
    where: { id: bookChapterId },
    select: {
      id: true,
      title: true,
      titleBn: true,
      pageStart: true,
      pageEnd: true,
      book: {
        select: {
          id: true,
          title: true,
          version: true,
          status: true,
          language: true,
          classSubject: {
            select: {
              classId: true,
              subjectId: true,
              class: { select: { name: true } },
              subject: { select: { name: true } },
            },
          },
        },
      },
      contents: {
        orderBy: { order: "asc" },
        select: {
          id: true,
          kind: true,
          html: true,
          pageNumber: true,
          source: true,
        },
      },
    },
  });

  if (
    !chapter ||
    chapter.book.id !== bookId ||
    chapter.book.classSubject.classId !== classId ||
    chapter.book.classSubject.subjectId !== subjectId
  ) {
    notFound();
  }

  const base = `/master/books/${classId}/${subjectId}/${bookId}`;
  const readiness = await bookAiReadiness();
  const existingPages = [
    ...new Set(
      chapter.contents
        .map((block) => block.pageNumber)
        .filter((page): page is number => page !== null),
    ),
  ];

  const editorFields = (block?: (typeof chapter.contents)[number]) => (
    <>
      {block ? <input type="hidden" name="contentId" value={block.id} /> : null}
      <input type="hidden" name="bookChapterId" value={chapter.id} />
      <FormGrid>
        <Field label="Block type">
          <select
            name="kind"
            defaultValue={block?.kind ?? "NORMAL"}
            className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
          >
            {KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="PDF page" hint="Shown next to the block and used by the report trace.">
          <Input
            name="pageNumber"
            type="number"
            min={1}
            defaultValue={block?.pageNumber ?? ""}
          />
        </Field>
      </FormGrid>
      <Field label="Content">
        <RichTextEditor
          name="html"
          defaultValue={block?.html ?? ""}
          placeholder="Copy the text of this block…"
          minHeight={180}
          ariaLabel="Block content"
          voiceLanguage={
            chapter.book.language === "EN"
              ? "EN"
              : chapter.book.language === "MIXED"
                ? "MIXED"
                : "BN"
          }
        />
      </Field>
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href={base}
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {chapter.book.title} · {chapter.book.version}
        </Link>
        <PageHeader
          title={chapter.title}
          description={`${chapter.book.classSubject.class.name} · ${chapter.book.classSubject.subject.name}${chapter.titleBn ? ` · ${chapter.titleBn}` : ""}`}
          actions={
            <ActionDialog
              trigger={
                <Button size="sm">
                  <Plus />
                  Add block
                </Button>
              }
              title={`Add a block to “${chapter.title}”`}
              action={saveBookContent}
              submitLabel="Add block"
              wide
            >
              {editorFields()}
            </ActionDialog>
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge variant={chapter.book.status === "PUBLISHED" ? "success" : "warning"}>
          {chapter.book.status === "PUBLISHED" ? "Published" : "Draft"}
        </Badge>
        <span>{chapter.contents.length} content blocks</span>
        {chapter.pageStart || chapter.pageEnd ? (
          <span>
            · PDF pages {chapter.pageStart ?? "?"}–{chapter.pageEnd ?? "?"}
          </span>
        ) : null}
      </div>

      <ChapterImageUpload
        chapterId={chapter.id}
        defaultFirstPage={chapter.pageStart}
        existingPages={existingPages}
        readiness={
          readiness.ok
            ? { ok: true, model: readiness.model }
            : { ok: false, error: readiness.error }
        }
      />

      {chapter.contents.length === 0 ? (
        <EmptyState
          icon={Pencil}
          title="No text in this chapter yet"
          description="Upload the chapter's page images above, or add the blocks by hand."
        />
      ) : (
        <Card className="flex flex-col gap-3 p-5">
          <ul className="flex flex-col gap-2">
            {chapter.contents.map((block, index) => (
              <li
                key={block.id}
                id={`content-${block.id}`}
                className="group scroll-mt-24 rounded-2xl bg-surface px-4 py-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="muted">{kindLabel(block.kind)}</Badge>
                  {block.pageNumber ? (
                    <span className="text-xs text-muted-foreground">
                      page {block.pageNumber}
                    </span>
                  ) : null}
                  {block.source === "MANUAL" ? (
                    <Badge variant="outline">Edited</Badge>
                  ) : null}
                  <div className="ml-auto flex items-center gap-1">
                    <ActionForm
                      action={moveBookContent}
                      values={{ contentId: block.id, direction: "up" }}
                      variant="ghost"
                      disabled={index === 0}
                    >
                      <ChevronUp />
                      <span className="sr-only">Move block up</span>
                    </ActionForm>
                    <ActionForm
                      action={moveBookContent}
                      values={{ contentId: block.id, direction: "down" }}
                      variant="ghost"
                      disabled={index === chapter.contents.length - 1}
                    >
                      <ChevronDown />
                      <span className="sr-only">Move block down</span>
                    </ActionForm>
                    <ActionDialog
                      trigger={
                        <Button variant="ghost" size="sm">
                          <Pencil />
                          <span className="sr-only">Edit block</span>
                        </Button>
                      }
                      title="Edit block"
                      action={saveBookContent}
                      submitLabel="Save block"
                      wide
                    >
                      {editorFields(block)}
                    </ActionDialog>
                    <ActionForm
                      action={deleteBookContent}
                      values={{ contentId: block.id }}
                      confirm="Delete this content block?"
                      variant="ghost"
                    >
                      <Trash2 />
                      <span className="sr-only">Delete block</span>
                    </ActionForm>
                  </div>
                </div>
                <div
                  className={`rich-text mt-2 text-foreground ${KIND_STYLES[block.kind] ?? "text-sm"}`}
                  dangerouslySetInnerHTML={{
                    __html: sanitizeBookHtml(block.html),
                  }}
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
