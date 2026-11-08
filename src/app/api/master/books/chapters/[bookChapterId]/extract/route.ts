import { revalidatePath } from "next/cache";
import { after, NextResponse } from "next/server";
import {
    runExtractionStep,
    startChapterExtraction,
} from "@/lib/books/extraction-runner";
import { bookAdminRequest } from "@/lib/books/route-guard";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { checkRateLimit, RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { storeChapterSource } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ bookChapterId: string }> };

/**
 * The body is the chapter's PDF, not multipart: it can be a whole scanned
 * chapter, and a server action would buffer it and cap it at 12 MB.
 */
export async function POST(request: Request, context: RouteContext) {
    const guard = await bookAdminRequest(request);
    if (!guard.ok) return guard.response;

    const { bookChapterId } = await context.params;

    const chapter = await db.bookChapter.findUnique({
        where: { id: bookChapterId },
        select: {
            id: true,
            bookId: true,
            _count: { select: { pages: true } },
        },
    });
    if (!chapter) {
        return NextResponse.json(
            { error: "That chapter no longer exists." },
            { status: 404 },
        );
    }
    if (chapter._count.pages > 0) {
        return NextResponse.json(
            {
                error:
                    "This chapter already has pages. Delete them first, or add the new pages from images.",
            },
            { status: 409 },
        );
    }

    const limit = checkRateLimit(
        `book-start:${guard.session.user.id}`,
        RATE_LIMITS.bookStart,
    );
    if (!limit.ok) {
        const seconds = retryAfterSeconds(limit);
        return NextResponse.json(
            {
                error: `Too many extractions started. Try again in ${Math.ceil(seconds / 60)} minutes.`,
            },
            { status: 429, headers: { "Retry-After": String(seconds) } },
        );
    }

    if (!request.body) {
        return NextResponse.json(
            { error: "The request carried no file." },
            { status: 400 },
        );
    }

    const saved = await storeChapterSource(
        chapter.bookId,
        chapter.id,
        request.body,
    );
    if (!saved.ok) {
        return NextResponse.json({ error: saved.error }, { status: 400 });
    }

    let started;
    try {
        started = await startChapterExtraction(
            chapter.bookId,
            chapter.id,
            guard.session.user.id,
        );
    } catch (error) {
        logger.error("books.chapter_extract.start_failed", error);
        return NextResponse.json(
            { error: "The extraction could not be started." },
            { status: 500 },
        );
    }
    if (!started.ok) {
        return NextResponse.json({ error: started.error }, { status: 400 });
    }

    after(async () => {
        try {
            await runExtractionStep(started.jobId);
        } catch (error) {
            logger.error("books.chapter_extract.first_step_failed", error);
        }
    });

    revalidatePath("/master", "layout");

    return NextResponse.json({
        ok: true,
        jobId: started.jobId,
        resumed: started.resumed,
    });
}
