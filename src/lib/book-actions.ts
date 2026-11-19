"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { PERMISSIONS, type PermissionKey } from "@/lib/permissions";
import { getBooksEnabled } from "@/lib/platform-settings";
import { canMaster } from "@/lib/session";
import { plainTextOf, sanitizeBookHtml } from "@/lib/books";
import { deletePageAssets } from "@/lib/books/assets";
import {
  forgetBookSource,
  retryExtractionChunk,
  resumeBookExtraction,
} from "@/lib/books/extraction-runner";
import { deleteBookSource } from "@/lib/storage";
import type { ActionState } from "@/lib/form-state";
import type { QuestionLanguage } from "@prisma/client";

async function requireMaster(permission: PermissionKey) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/master");
  if (!canMaster(session, permission)) redirect("/master?denied=1");
  if (!(await getBooksEnabled())) redirect("/master");
  return session;
}

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function int(formData: FormData, key: string, fallback = 0) {
  const value = Number.parseInt(text(formData, key), 10);
  return Number.isFinite(value) ? value : fallback;
}

function optionalInt(formData: FormData, key: string) {
  const value = Number.parseInt(text(formData, key), 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

const LANGUAGES: QuestionLanguage[] = ["BN", "EN", "MIXED"];

function refresh() {
  revalidatePath("/master", "layout");
  revalidatePath("/books", "layout");
}

function bookPath(classId: string, subjectId: string, bookId: string) {
  return `/master/books/${classId}/${subjectId}/${bookId}`;
}

/* ------------------------------------------------------------------ */
/* Books                                                               */
/* ------------------------------------------------------------------ */

export async function createBook(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const classSubjectId = text(formData, "classSubjectId");
  const title = text(formData, "title");
  const titleBn = text(formData, "titleBn");
  const version = text(formData, "version");
  const language = text(formData, "language") as QuestionLanguage;

  if (!classSubjectId) return { error: t("Choose a class and subject first.") };
  if (!title) return { error: t("Enter the book title.") };
  if (!version) return { error: t("Name the version, such as “Bangla version”.") };
  if (!LANGUAGES.includes(language)) return { error: t("Choose a language.") };

  const mapping = await db.classSubject.findUnique({
    where: { id: classSubjectId },
    select: { classId: true, subjectId: true },
  });
  if (!mapping) return { error: t("That class and subject mapping no longer exists.") };

  const last = await db.book.findFirst({
    where: { classSubjectId },
    orderBy: { order: "desc" },
    select: { order: true },
  });

  const created = await db.book.create({
    data: {
      classSubjectId,
      title,
      titleBn: titleBn || null,
      version,
      language,
      order: (last?.order ?? 0) + 1,
      createdById: session.user.id,
    },
    select: { id: true },
  });

  await recordAudit({
    action: "books.book_created",
    entityType: "Book",
    entityId: created.id,
    actorId: session.user.id,
    metadata: { title, version, classSubjectId },
  });

  refresh();
  redirect(
    `${bookPath(mapping.classId, mapping.subjectId, created.id)}?upload=1`,
  );
}

export async function updateBook(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const bookId = text(formData, "bookId");
  const title = text(formData, "title");
  const titleBn = text(formData, "titleBn");
  const version = text(formData, "version");
  const language = text(formData, "language") as QuestionLanguage;

  if (!title) return { error: t("Enter the book title.") };
  if (!version) return { error: t("Name the version.") };
  if (!LANGUAGES.includes(language)) return { error: t("Choose a language.") };

  const updated = await db.book.update({
    where: { id: bookId },
    data: { title, titleBn: titleBn || null, version, language },
    select: { id: true },
  });

  await recordAudit({
    action: "books.book_updated",
    entityType: "Book",
    entityId: updated.id,
    actorId: session.user.id,
    metadata: { title, version, language },
  });

  refresh();
  return { success: t("Book updated.") };
}

export async function setBookPublished(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const bookId = text(formData, "bookId");
  const publish = text(formData, "publish") === "true";

  const book = await db.book.findUnique({
    where: { id: bookId },
    select: { id: true, title: true, status: true },
  });
  if (!book) return { error: t("Book not found.") };

  if (publish) {
    const filled = await db.bookChapter.count({
      where: { bookId, pages: { some: {} } },
    });
    if (filled === 0) {
      return {
        error: t("Nothing to publish yet. Extract or add content to a chapter first."),
      };
    }
  }

  await db.book.update({
    where: { id: bookId },
    data: publish
      ? { status: "PUBLISHED", publishedAt: new Date() }
      : { status: "DRAFT", publishedAt: null },
  });

  await recordAudit({
    action: publish ? "books.book_published" : "books.book_unpublished",
    entityType: "Book",
    entityId: bookId,
    actorId: session.user.id,
    metadata: { title: book.title },
  });

  refresh();
  return { success: publish ? t("Book published.") : t("Book unpublished.") };
}

export async function deleteBook(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const bookId = text(formData, "bookId");

  const book = await db.book.findUnique({
    where: { id: bookId },
    select: {
      id: true,
      title: true,
      version: true,
      status: true,
      classSubject: { select: { classId: true, subjectId: true } },
    },
  });
  if (!book) return { error: t("Book not found.") };
  if (book.status === "PUBLISHED") {
    return { error: t("Unpublish this book before deleting it.") };
  }

  await db.book.delete({ where: { id: bookId } });
  forgetBookSource(bookId);
  await deleteBookSource(bookId);

  await recordAudit({
    action: "books.book_deleted",
    entityType: "Book",
    entityId: bookId,
    actorId: session.user.id,
    metadata: { title: book.title, version: book.version },
  });

  refresh();
  redirect(
    `/master/books/${book.classSubject.classId}/${book.classSubject.subjectId}`,
  );
}

/* ------------------------------------------------------------------ */
/* Book chapters                                                       */
/* ------------------------------------------------------------------ */

export async function createBookChapter(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const bookId = text(formData, "bookId");
  const title = text(formData, "title");
  const titleBn = text(formData, "titleBn");
  const pageStart = optionalInt(formData, "pageStart");
  const pageEnd = optionalInt(formData, "pageEnd");

  if (!bookId) return { error: t("Choose a book first.") };
  if (!title) return { error: t("Enter a chapter title.") };
  if (pageStart && pageEnd && pageEnd < pageStart) {
    return { error: t("The last page cannot come before the first page.") };
  }

  const last = await db.bookChapter.findFirst({
    where: { bookId },
    orderBy: { order: "desc" },
    select: { order: true },
  });

  const created = await db.bookChapter.create({
    data: {
      bookId,
      title,
      titleBn: titleBn || null,
      order: (last?.order ?? 0) + 1,
      pageStart,
      pageEnd,
    },
    select: { id: true },
  });

  await recordAudit({
    action: "books.chapter_created",
    entityType: "BookChapter",
    entityId: created.id,
    actorId: session.user.id,
    metadata: { bookId, title },
  });

  refresh();
  return { success: t("Chapter “{title}” added.", { title }) };
}

export async function updateBookChapter(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const bookChapterId = text(formData, "bookChapterId");
  const title = text(formData, "title");
  const titleBn = text(formData, "titleBn");
  const pageStart = optionalInt(formData, "pageStart");
  const pageEnd = optionalInt(formData, "pageEnd");

  if (!title) return { error: t("Enter a chapter title.") };
  if (pageStart && pageEnd && pageEnd < pageStart) {
    return { error: t("The last page cannot come before the first page.") };
  }

  await db.bookChapter.update({
    where: { id: bookChapterId },
    data: { title, titleBn: titleBn || null, pageStart, pageEnd },
  });

  await recordAudit({
    action: "books.chapter_updated",
    entityType: "BookChapter",
    entityId: bookChapterId,
    actorId: session.user.id,
    metadata: { title, pageStart, pageEnd },
  });

  refresh();
  return { success: t("Chapter updated.") };
}

export async function moveBookChapter(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const bookChapterId = text(formData, "bookChapterId");
  const direction = text(formData, "direction");

  const chapter = await db.bookChapter.findUnique({
    where: { id: bookChapterId },
    select: { id: true, bookId: true, order: true },
  });
  if (!chapter) return { error: t("Chapter not found.") };

  const siblings = await db.bookChapter.findMany({
    where: { bookId: chapter.bookId },
    orderBy: { order: "asc" },
    select: { id: true, order: true },
  });
  const index = siblings.findIndex((item) => item.id === bookChapterId);
  const neighbour = siblings[direction === "up" ? index - 1 : index + 1];
  if (!neighbour) return { error: t("Already at the edge.") };

  await db.$transaction([
    db.bookChapter.update({ where: { id: bookChapterId }, data: { order: -1 } }),
    db.bookChapter.update({
      where: { id: neighbour.id },
      data: { order: chapter.order },
    }),
    db.bookChapter.update({
      where: { id: bookChapterId },
      data: { order: neighbour.order },
    }),
  ]);

  await recordAudit({
    action: "books.chapter_moved",
    entityType: "BookChapter",
    entityId: bookChapterId,
    actorId: session.user.id,
    metadata: { direction },
  });

  refresh();
  return { success: t("Chapter reordered.") };
}

export async function deleteBookChapter(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const bookChapterId = text(formData, "bookChapterId");

  const chapter = await db.bookChapter.findUnique({
    where: { id: bookChapterId },
    select: { id: true, title: true, _count: { select: { pages: true } } },
  });
  if (!chapter) return { error: t("Chapter not found.") };

  await db.bookChapter.delete({ where: { id: bookChapterId } });

  await recordAudit({
    action: "books.chapter_deleted",
    entityType: "BookChapter",
    entityId: bookChapterId,
    actorId: session.user.id,
    metadata: { title: chapter.title, pages: chapter._count.pages },
  });

  refresh();
  return { success: t("Chapter “{title}” deleted.", { title: chapter.title }) };
}

export async function linkBookChapter(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const bookChapterId = text(formData, "bookChapterId");
  const chapterId = text(formData, "chapterId") || null;

  const bookChapter = await db.bookChapter.findUnique({
    where: { id: bookChapterId },
    select: {
      id: true,
      title: true,
      book: { select: { classSubjectId: true } },
    },
  });
  if (!bookChapter) return { error: t("Chapter not found.") };

  if (chapterId) {
    const chapter = await db.chapter.findUnique({
      where: { id: chapterId },
      select: { classSubjectId: true },
    });
    if (!chapter) return { error: t("That curriculum chapter no longer exists.") };
    if (chapter.classSubjectId !== bookChapter.book.classSubjectId) {
      return { error: t("Link only chapters from the same class and subject.") };
    }
  }

  await db.bookChapter.update({
    where: { id: bookChapterId },
    data: { chapterId },
  });

  await recordAudit({
    action: "books.chapter_linked",
    entityType: "BookChapter",
    entityId: bookChapterId,
    actorId: session.user.id,
    metadata: { title: bookChapter.title, chapterId },
  });

  refresh();
  return {
    success: chapterId
      ? t("Chapter linked to the curriculum.")
      : t("Curriculum link removed."),
  };
}

/* ------------------------------------------------------------------ */
/* Pages                                                               */
/* ------------------------------------------------------------------ */

export async function saveBookPage(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const pageId = text(formData, "pageId");
  const bookChapterId = text(formData, "bookChapterId");
  const pageNumber = optionalInt(formData, "pageNumber");
  const html = sanitizeBookHtml(text(formData, "html"));
  const plainText = plainTextOf(html);

  if (!plainText) return { error: t("Enter the page text.") };

  if (pageId) {
    const existing = await db.bookPage.findUnique({
      where: { id: pageId },
      select: { id: true, bookChapterId: true },
    });
    if (!existing) return { error: t("That page no longer exists.") };

    await db.bookPage.update({
      where: { id: pageId },
      data: { html, plainText, pageNumber, source: "MANUAL" },
    });

    await recordAudit({
      action: "books.page_updated",
      entityType: "BookPage",
      entityId: pageId,
      actorId: session.user.id,
      metadata: { bookChapterId: existing.bookChapterId },
    });

    refresh();
    return { success: t("Page saved.") };
  }

  if (!bookChapterId) return { error: t("Choose a chapter first.") };

  const last = await db.bookPage.findFirst({
    where: { bookChapterId },
    orderBy: { order: "desc" },
    select: { order: true },
  });

  const created = await db.bookPage.create({
    data: {
      bookChapterId,
      order: (last?.order ?? 0) + 1,
      pageNumber,
      html,
      plainText,
      source: "MANUAL",
    },
    select: { id: true },
  });

  await recordAudit({
    action: "books.page_created",
    entityType: "BookPage",
    entityId: created.id,
    actorId: session.user.id,
    metadata: { bookChapterId },
  });

  refresh();
  return { success: t("Page added.") };
}

export async function deleteBookPage(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const pageId = text(formData, "pageId");

  const page = await db.bookPage.findUnique({
    where: { id: pageId },
    select: {
      id: true,
      bookChapterId: true,
      bookChapter: { select: { bookId: true } },
      _count: { select: { reports: true } },
    },
  });
  if (!page) return { error: t("That page no longer exists.") };

  await db.bookPage.delete({ where: { id: pageId } });
  await deletePageAssets(page.bookChapter.bookId, pageId);

  await recordAudit({
    action: "books.page_deleted",
    entityType: "BookPage",
    entityId: pageId,
    actorId: session.user.id,
    metadata: {
      bookChapterId: page.bookChapterId,
      reports: page._count.reports,
    },
  });

  refresh();
  return { success: t("Page deleted.") };
}

export async function moveBookPage(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const pageId = text(formData, "pageId");
  const direction = text(formData, "direction");

  const page = await db.bookPage.findUnique({
    where: { id: pageId },
    select: { id: true, bookChapterId: true, order: true },
  });
  if (!page) return { error: t("Page not found.") };

  const siblings = await db.bookPage.findMany({
    where: { bookChapterId: page.bookChapterId },
    orderBy: { order: "asc" },
    select: { id: true, order: true },
  });
  const index = siblings.findIndex((item) => item.id === pageId);
  const neighbour = siblings[direction === "up" ? index - 1 : index + 1];
  if (!neighbour) return { error: t("Already at the edge.") };

  await db.$transaction([
    db.bookPage.update({ where: { id: pageId }, data: { order: -1 } }),
    db.bookPage.update({
      where: { id: neighbour.id },
      data: { order: page.order },
    }),
    db.bookPage.update({
      where: { id: pageId },
      data: { order: neighbour.order },
    }),
  ]);

  await recordAudit({
    action: "books.page_moved",
    entityType: "BookPage",
    entityId: pageId,
    actorId: session.user.id,
    metadata: { direction },
  });

  refresh();
  return { success: t("Page reordered.") };
}

export async function moveBookPageToChapter(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const pageId = text(formData, "pageId");
  const targetChapterId = text(formData, "targetChapterId");

  const page = await db.bookPage.findUnique({
    where: { id: pageId },
    select: {
      id: true,
      order: true,
      pdfPage: true,
      bookChapterId: true,
      bookChapter: {
        select: { id: true, title: true, bookId: true },
      },
    },
  });
  if (!page) return { error: t("Page not found.") };
  if (page.bookChapterId === targetChapterId) {
    return { error: t("That page is already in this chapter.") };
  }

  const target = await db.bookChapter.findUnique({
    where: { id: targetChapterId },
    select: { id: true, title: true, bookId: true },
  });
  if (!target || target.bookId !== page.bookChapter.bookId) {
    return { error: t("Choose another chapter of the same book.") };
  }

  // A page moving between chapters no longer holds a position in the source PDF.
  const last = await db.bookPage.findFirst({
    where: { bookChapterId: target.id },
    orderBy: { order: "desc" },
    select: { order: true },
  });

  await db.bookPage.update({
    where: { id: pageId },
    data: {
      bookChapterId: target.id,
      order: (last?.order ?? 0) + 1,
      pdfPage: null,
    },
  });

  await recordAudit({
    action: "books.page_moved_chapter",
    entityType: "BookPage",
    entityId: pageId,
    actorId: session.user.id,
    metadata: {
      from: page.bookChapter.id,
      to: target.id,
    },
  });

  refresh();
  return { success: t("Page moved to “{title}”.", { title: target.title }) };
}

/* ------------------------------------------------------------------ */
/* Extraction                                                          */
/* ------------------------------------------------------------------ */

export async function retryBookChunk(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const jobId = text(formData, "jobId");
  const index = int(formData, "index", -1);
  if (index < 0) return { error: t("Choose a page range to retry.") };

  const result = await retryExtractionChunk(jobId, index);
  if (!result.ok) return { error: t.text(result.error) };

  await recordAudit({
    action: "books.chunk_retried",
    entityType: "BookExtractionJob",
    entityId: jobId,
    actorId: session.user.id,
    metadata: { index, pageStart: result.pageStart, pageEnd: result.pageEnd },
  });

  refresh();
  return {
    success: t("Pages {start}–{end} queued again.", {
      start: result.pageStart,
      end: result.pageEnd,
    }),
  };
}

export async function resumeBookJob(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const jobId = text(formData, "jobId");

  const result = await resumeBookExtraction(jobId);
  if (!result.ok) return { error: t.text(result.error) };

  await recordAudit({
    action: "books.extraction_resumed",
    entityType: "BookExtractionJob",
    entityId: jobId,
    actorId: session.user.id,
  });

  refresh();
  return { success: t("Extraction resumed.") };
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

export async function resolveBookReport(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.bookManage);
  const reportId = text(formData, "reportId");
  const status = text(formData, "status");

  if (status !== "RESOLVED" && status !== "DISMISSED") {
    return { error: t("Choose how to close the report.") };
  }

  const report = await db.bookPageReport.findUnique({
    where: { id: reportId },
    select: { id: true, status: true },
  });
  if (!report) return { error: t("That report no longer exists.") };

  await db.bookPageReport.update({
    where: { id: reportId },
    data: {
      status,
      resolvedById: session.user.id,
      resolvedAt: new Date(),
    },
  });

  await recordAudit({
    action: `books.report_${status.toLowerCase()}`,
    entityType: "BookPageReport",
    entityId: reportId,
    actorId: session.user.id,
  });

  refresh();
  return {
    success:
      status === "RESOLVED" ? t("Report resolved.") : t("Report dismissed."),
  };
}
