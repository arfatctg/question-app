import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

type Params = { params: Promise<{ pageId: string }> };

/**
 * The "one-click trace". A report links here, never to a chapter URL, so the
 * link still lands on the page after it is moved to another chapter.
 */
export default async function BookPageTracePage({ params }: Params) {
  await requireMasterAccess(PERMISSIONS.bookView);
  const { pageId } = await params;

  const page = await db.bookPage.findUnique({
    where: { id: pageId },
    select: {
      id: true,
      bookChapter: {
        select: {
          id: true,
          book: {
            select: {
              id: true,
              classSubject: { select: { classId: true, subjectId: true } },
            },
          },
        },
      },
    },
  });

  if (!page) notFound();

  const { book } = page.bookChapter;
  const chapterId = page.bookChapter.id;

  redirect(
    `/master/books/${book.classSubject.classId}/${book.classSubject.subjectId}/${book.id}/chapters/${chapterId}#page-${page.id}`,
  );
}
