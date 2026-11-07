import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { bookSourceKey, deleteBookSource, storeBookSource } from "@/lib/storage";
import { readPdfInfo, readSourceBytes } from "@/lib/books/pdf";
import { forgetBookSource } from "@/lib/books/extraction-runner";
import { bookAdminRequest } from "@/lib/books/route-guard";
import { checkRateLimit, RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ bookId: string }> };

/** The body is the PDF itself; multipart would buffer it and actions cap at 12 MB. */
export async function PUT(request: Request, context: RouteContext) {
    const guard = await bookAdminRequest(request);
    if (!guard.ok) return guard.response;

    const { bookId } = await context.params;

    const book = await db.book.findUnique({
        where: { id: bookId },
        select: { id: true },
    });
    if (!book) {
        return NextResponse.json(
            { error: "That book no longer exists." },
            { status: 404 },
        );
    }

    const extracted = await db.bookChapter.count({
        where: { bookId, contents: { some: {} } },
    });
    if (extracted > 0) {
        return NextResponse.json(
            {
                error:
                    "This book already has extracted text. Create a new version for a different PDF instead of replacing the source.",
            },
            { status: 409 },
        );
    }

    const limit = checkRateLimit(
        `book-source:${guard.session.user.id}`,
        RATE_LIMITS.bookStart,
    );
    if (!limit.ok) {
        const seconds = retryAfterSeconds(limit);
        return NextResponse.json(
            { error: `Too many uploads. Try again in ${seconds} seconds.` },
            { status: 429, headers: { "Retry-After": String(seconds) } },
        );
    }

    if (!request.body) {
        return NextResponse.json(
            { error: "The request carried no file." },
            { status: 400 },
        );
    }

    const saved = await storeBookSource(bookId, request.body);
    if (!saved.ok) {
        return NextResponse.json({ error: saved.error }, { status: 400 });
    }

    let pageCount: number;
    try {
        const info = await readPdfInfo(await readSourceBytes(bookId));
        if (!info.ok) {
            await deleteBookSource(bookId);
            return NextResponse.json({ error: info.error }, { status: 400 });
        }
        pageCount = info.pageCount;
    } catch (error) {
        logger.error("books.source.inspect_failed", error);
        await deleteBookSource(bookId);
        return NextResponse.json(
            { error: "That PDF could not be opened." },
            { status: 400 },
        );
    }

    await db.book.update({
        where: { id: bookId },
        data: {
            sourceKey: bookSourceKey(bookId),
            sourceSize: saved.size,
            sourceChecksum: saved.checksum,
            pageCount,
            contentStartPage: null,
            printedOffset: null,
        },
    });
    forgetBookSource(bookId);

    return NextResponse.json({ ok: true, pageCount, size: saved.size });
}
