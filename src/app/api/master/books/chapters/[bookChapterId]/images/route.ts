import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { extractPageText } from "@/lib/ai/book-page";
import { loadAiConfig } from "@/lib/ai/provider";
import { recordAudit } from "@/lib/audit";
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
 * One request carries one page image as its raw body and appends the
 * transcribed blocks to the chapter. Nothing but the text is stored.
 */
export async function POST(request: Request, context: RouteContext) {
    const guard = await bookAdminRequest(request);
    if (!guard.ok) return guard.response;

    const { bookChapterId } = await context.params;

    const limit = checkRateLimit(
        `book-page:${guard.session.user.id}`,
        RATE_LIMITS.bookPage,
    );
    if (!limit.ok) {
        const seconds = retryAfterSeconds(limit);
        return NextResponse.json(
            {
                error: `Too many pages uploaded. Try again in ${Math.ceil(seconds / 60)} minutes.`,
            },
            { status: 429, headers: { "Retry-After": String(seconds) } },
        );
    }

    const chapter = await db.bookChapter.findUnique({
        where: { id: bookChapterId },
        select: {
            id: true,
            title: true,
            book: {
                select: {
                    title: true,
                    language: true,
                },
            },
        },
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
    if (!EXTENSIONS[mimeType]) {
        return NextResponse.json(
            { error: "Send a PNG, JPEG or WebP image as the request body." },
            { status: 415 },
        );
    }

    const limitMb = Math.round(MAX_PAGE_IMAGE_BYTES / (1024 * 1024));
    const declared = Number(request.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > MAX_PAGE_IMAGE_BYTES) {
        return NextResponse.json(
            { error: `Each page image must be ${limitMb} MB or smaller.` },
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
            { error: `Each page image must be ${limitMb} MB or smaller.` },
            { status: 413 },
        );
    }
    if (!isPageImage(mimeType, bytes)) {
        return NextResponse.json(
            { error: "That file is not a PNG, JPEG or WebP image." },
            { status: 415 },
        );
    }

    const pageParam = new URL(request.url).searchParams.get("page");
    const parsedPage = pageParam ? Number.parseInt(pageParam, 10) : Number.NaN;
    const pageNumber =
        Number.isInteger(parsedPage) && parsedPage > 0 && parsedPage <= 10_000
            ? parsedPage
            : null;

    const loaded = await loadAiConfig();
    if (!loaded.ok) {
        return NextResponse.json({ error: loaded.error }, { status: 400 });
    }

    let extracted;
    try {
        extracted = await extractPageText(
            loaded.config,
            {
                bytes,
                mimeType,
                fileName: `page-${pageNumber ?? 1}.${EXTENSIONS[mimeType]}`,
            },
            {
                bookTitle: chapter.book.title,
                chapterTitle: chapter.title,
                language: chapter.book.language,
            },
        );
    } catch (error) {
        logger.error("books.page.extract_failed", error);
        return NextResponse.json(
            { error: "The AI provider could not be reached for this page." },
            { status: 502 },
        );
    }
    if (!extracted.ok) {
        logger.warn("books.page.extract_refused", {
            chapterId: chapter.id,
            error: extracted.error,
        });
        return NextResponse.json({ error: extracted.error }, { status: 502 });
    }

    const { value, tokensUsed } = extracted;
    if (value.blocks.length === 0) {
        return NextResponse.json({
            ok: true,
            added: 0,
            pageNumber,
            tokensUsed,
            reason:
                value.skipReason ||
                "No readable text was found on that image. Try a sharper scan.",
        });
    }

    let added: number;
    try {
        added = await db.$transaction(async (tx) => {
            const last = await tx.bookContent.findFirst({
                where: { bookChapterId: chapter.id },
                orderBy: { order: "desc" },
                select: { order: true },
            });
            const start = (last?.order ?? 0) + 1;
            await tx.bookContent.createMany({
                data: value.blocks.map((block, index) => ({
                    bookChapterId: chapter.id,
                    order: start + index,
                    kind: block.kind,
                    html: block.html,
                    plainText: block.plainText,
                    pageNumber,
                    source: "AI",
                })),
            });
            return value.blocks.length;
        });
    } catch (error) {
        logger.error("books.page.save_failed", error);
        return NextResponse.json(
            {
                error:
                    "Those blocks could not be saved. If another upload was running, try this page again.",
            },
            { status: 500 },
        );
    }

    revalidatePath("/master", "layout");
    revalidatePath("/books", "layout");

    await recordAudit({
        action: "books.content_extracted_from_image",
        entityType: "BookChapter",
        entityId: chapter.id,
        actorId: guard.session.user.id,
        metadata: { blocks: added, pageNumber, tokensUsed },
    });

    return NextResponse.json({ ok: true, added, pageNumber, tokensUsed });
}
