import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

type Params = { params: Promise<{ contentId: string }> };

/**
 * The "one-click trace". A report links here, never to a chapter URL, so the
 * link still lands on the block after it is moved to another chapter.
 */
export default async function BookContentTracePage({ params }: Params) {
  await requireMasterAccess(PERMISSIONS.bookView);
  const { contentId } = await params;

  const content = await db.bookContent.findUnique({
    where: { id: contentId },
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

  if (!content) notFound();

  const { book } = content.bookChapter;
  const chapterId = content.bookChapter.id;

  redirect(
    `/master/books/${book.classSubject.classId}/${book.classSubject.subjectId}/${book.id}/chapters/${chapterId}#content-${content.id}`,
  );
}
