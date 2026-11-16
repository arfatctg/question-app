import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { extractPage } from "@/lib/ai/book-page";
import { loadAiConfig } from "@/lib/ai/provider";
import { recordAudit } from "@/lib/audit";
import { storePageImage } from "@/lib/books/assets";
import { placePictures } from "@/lib/books/pictures";
import { cropImage } from "@/lib/books/render";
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
 * One request carries one photographed page as its raw body and appends a
 * single `BookPage` to the chapter. Illustrations are cut out of that same
 * photo, so the stored page reads like the printed one.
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
                    id: true,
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
        extracted = await extractPage(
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
    if (value.skip || !value.html.trim()) {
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

    let page;
    try {
        page = await db.$transaction(
            async (tx) => {
                const last = await tx.bookPage.findFirst({
                    where: { bookChapterId: chapter.id },
                    orderBy: { order: "desc" },
                    select: { order: true },
                });
                return tx.bookPage.create({
                    data: {
                        bookChapterId: chapter.id,
                        order: (last?.order ?? 0) + 1,
                        pageNumber,
                        pdfPage: null,
                        html: value.html,
                        plainText: value.plainText,
                        source: "AI",
                    },
                    select: { id: true, order: true },
                });
            },
            { isolationLevel: "Serializable" },
        );
    } catch (error) {
        logger.error("books.page.save_failed", error);
        return NextResponse.json(
            {
                error:
                    "That page could not be saved. If another upload was running, try this page again.",
            },
            { status: 500 },
        );
    }

    if (value.illustrations.length > 0) {
        try {
            const urls = new Map<number, string>();
            for (const illustration of value.illustrations) {
                const png = await cropImage(bytes, illustration.box);
                urls.set(
                    illustration.index,
                    await storePageImage(chapter.book.id, page.id, png),
                );
            }
            await db.bookPage.update({
                where: { id: page.id },
                data: { html: placePictures(value.html, urls) },
            });
        } catch (error) {
            logger.warn("books.page.pictures_failed", {
                pageId: page.id,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    revalidatePath("/master", "layout");
    revalidatePath("/books", "layout");

    await recordAudit({
        action: "books.page_extracted_from_image",
        entityType: "BookChapter",
        entityId: chapter.id,
        actorId: guard.session.user.id,
        metadata: {
            pageId: page.id,
            order: page.order,
            pictures: value.illustrations.length,
            pageNumber,
            tokensUsed,
        },
    });

    return NextResponse.json({
        ok: true,
        added: 1,
        pageId: page.id,
        order: page.order,
        pageNumber,
        pictures: value.illustrations.length,
        tokensUsed,
    });
}
