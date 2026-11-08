import { NextResponse } from "next/server";
import { storeInlineImage } from "@/lib/books/assets";
import { bookAdminRequest } from "@/lib/books/route-guard";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { checkRateLimit, RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { isPageImage, MAX_PAGE_IMAGE_BYTES } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ bookChapterId: string }> };

const EXTENSIONS: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
};

/**
 * An image the super admin drops into a page while editing. The body is the
 * image itself; the editor inserts the returned URL.
 */
export async function POST(request: Request, context: RouteContext) {
    const guard = await bookAdminRequest(request);
    if (!guard.ok) return guard.response;

    const { bookChapterId } = await context.params;

    const limit = checkRateLimit(
        `book-media:${guard.session.user.id}`,
        RATE_LIMITS.bookPage,
    );
    if (!limit.ok) {
        const seconds = retryAfterSeconds(limit);
        return NextResponse.json(
            {
                error: `Too many images uploaded. Try again in ${Math.ceil(seconds / 60)} minutes.`,
            },
            { status: 429, headers: { "Retry-After": String(seconds) } },
        );
    }

    const chapter = await db.bookChapter.findUnique({
        where: { id: bookChapterId },
        select: { bookId: true },
    });
    if (!chapter) {
        return NextResponse.json(
            { error: "That chapter no longer exists." },
            { status: 404 },
        );
    }

    const mimeType = (request.headers.get("content-type") ?? "")
        .split(";")[0]
        .trim()
        .toLowerCase();
    const extension = EXTENSIONS[mimeType];
    if (!extension) {
        return NextResponse.json(
            { error: "Send a PNG, JPEG or WebP image as the request body." },
            { status: 415 },
        );
    }

    const limitMb = Math.round(MAX_PAGE_IMAGE_BYTES / (1024 * 1024));
    const declared = Number(request.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > MAX_PAGE_IMAGE_BYTES) {
        return NextResponse.json(
            { error: `Images must be ${limitMb} MB or smaller.` },
            { status: 413 },
        );
    }

    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength === 0) {
        return NextResponse.json(
            { error: "The request carried no image." },
            { status: 400 },
        );
    }
    if (bytes.byteLength > MAX_PAGE_IMAGE_BYTES) {
        return NextResponse.json(
            { error: `Images must be ${limitMb} MB or smaller.` },
            { status: 413 },
        );
    }
    if (!isPageImage(mimeType, bytes)) {
        return NextResponse.json(
            { error: "That file is not a PNG, JPEG or WebP image." },
            { status: 415 },
        );
    }

    try {
        const url = await storeInlineImage(chapter.bookId, bytes, extension);
        return NextResponse.json({ ok: true, url });
    } catch (error) {
        logger.error("books.media.store_failed", error);
        return NextResponse.json(
            { error: "The image could not be saved." },
            { status: 500 },
        );
    }
}
