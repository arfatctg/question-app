import { Prisma, type BookChunkStatus } from "@prisma/client";
import { db } from "@/lib/db";
import {
    imageCapability,
    loadAiConfig,
    type AiConfig,
    type ProviderAttachment,
} from "@/lib/ai/provider";
import {
    extractContentChunk,
    extractOutline,
    type BookOutline,
    type ChunkContent,
    type ExtractResult,
    type PageIllustration,
} from "@/lib/ai/book-extract";
import {
    DEFAULT_CHUNK_PAGES,
    MAX_BOOK_PAGES,
    planChunks,
} from "@/lib/books/chunking";
import { readKeyBytes, readPdfInfo } from "@/lib/books/pdf";
import {
    CHUNK_SCALE_TO,
    OUTLINE_SCALE_TO,
    renderPageImages,
    type RenderedPage,
} from "@/lib/books/page-images";
import { cropImage } from "@/lib/books/render";
import { storePageImage } from "@/lib/books/assets";
import { placePictures, stripMarkers } from "@/lib/books/pictures";
import {
    bookChapterSourceKey,
    bookSourceKey,
    deleteStoredPdf,
} from "@/lib/storage";

/** Pages read in the single outline call. */
export const PREVIEW_PAGES = 30;
export const DEFAULT_TOKEN_BUDGET = 1_500_000;

/** One initial attempt plus two retries for a page range that fails. */
const MAX_ATTEMPTS = 3;
const MAX_CONSECUTIVE_FAILURES = 3;
const STALE_RUNNING_MS = 5 * 60 * 1000;
const SOURCE_CACHE_BYTES = 60 * 1024 * 1024;

export type JobStatus =
    | "QUEUED"
    | "EXTRACTING"
    | "REVIEW"
    | "COMPLETED"
    | "FAILED"
    | "CANCELLED";

const TERMINAL = new Set<JobStatus>([
    "REVIEW",
    "COMPLETED",
    "FAILED",
    "CANCELLED",
]);

export type StepResult = {
    ok: boolean;
    jobId: string;
    status: JobStatus;
    phase: "outline" | "content" | "done";
    chunksDone: number;
    chunksTotal: number;
    tokensUsed: number;
    error: string | null;
    warnings: string[];
};

export type StartResult =
    | { ok: true; jobId: string; resumed: boolean }
    | { ok: false; error: string };

type JobWarnings = { messages: string[]; consecutiveFailures: number };

function readWarnings(value: Prisma.JsonValue | null): JobWarnings {
    const record = (value ?? {}) as Record<string, unknown>;
    return {
        messages: Array.isArray(record.messages)
            ? record.messages.filter(
                  (entry): entry is string => typeof entry === "string",
              )
            : [],
        consecutiveFailures:
            typeof record.consecutiveFailures === "number" &&
            Number.isFinite(record.consecutiveFailures)
                ? record.consecutiveFailures
                : 0,
    };
}

/* ------------------------------------------------------------------ */
/* Source PDF cache (one file at a time)                               */
/* ------------------------------------------------------------------ */

let cachedSource: {
    bookId: string;
    key: string;
    bytes: Uint8Array;
    at: number;
} | null = null;

async function sourceBytes(bookId: string, key: string): Promise<Uint8Array> {
    if (
        cachedSource &&
        cachedSource.key === key &&
        Date.now() - cachedSource.at < 10 * 60 * 1000
    ) {
        return cachedSource.bytes;
    }
    const bytes = await readKeyBytes(key);
    cachedSource =
        bytes.byteLength <= SOURCE_CACHE_BYTES
            ? { bookId, key, bytes, at: Date.now() }
            : null;
    return bytes;
}

export function forgetBookSource(bookId: string) {
    if (cachedSource?.bookId === bookId) cachedSource = null;
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

async function requireImageModel(config: AiConfig) {
    const capability = await imageCapability(config);
    if (capability === "image") return null;
    return `"${config.model}" cannot read page images, so headings and bold text would be lost. Choose an image-capable model, such as google/gemini-2.5-flash, in Settings.`;
}

/** One image attachment per rendered page, in page order. */
function attachmentsOf(images: RenderedPage[]): ProviderAttachment[] {
    return images.map((image) => ({
        bytes: image.bytes,
        mimeType: image.mimeType,
        fileName: image.fileName,
    }));
}

const RENDER_FAILED =
    "The pages could not be rendered to images. Install poppler-utils (pdftoppm) on the server and try again.";

export async function startBookExtraction(
    bookId: string,
    userId: string,
): Promise<StartResult> {
    const book = await db.book.findUnique({
        where: { id: bookId },
        select: { id: true, sourceKey: true, pageCount: true },
    });
    if (!book) return { ok: false, error: "That book no longer exists." };
    if (!book.sourceKey) {
        return { ok: false, error: "Upload the textbook PDF first." };
    }

    const loaded = await loadAiConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error };
    const { config } = loaded;

    const unsupported = await requireImageModel(config);
    if (unsupported) return { ok: false, error: unsupported };

    let pageCount = book.pageCount;
    if (!pageCount) {
        const info = await readPdfInfo(await sourceBytes(bookId, bookSourceKey(bookId)));
        if (!info.ok) return { ok: false, error: info.error };
        pageCount = info.pageCount;
        await db.book.update({
            where: { id: bookId },
            data: { pageCount },
        });
    }

    try {
        const result = await db.$transaction(
            async (tx): Promise<{ jobId: string; resumed: boolean }> => {
                const active = await tx.bookExtractionJob.findFirst({
                    where: {
                        bookId,
                        status: { in: ["QUEUED", "EXTRACTING"] },
                    },
                    select: { id: true },
                });
                if (active) return { jobId: active.id, resumed: true };

                const created = await tx.bookExtractionJob.create({
                    data: {
                        bookId,
                        status: "QUEUED",
                        provider: config.provider,
                        model: config.model,
                        totalPages: pageCount,
                        chunkSize: DEFAULT_CHUNK_PAGES,
                        tokenBudget: DEFAULT_TOKEN_BUDGET,
                        maxPages: Math.min(pageCount, MAX_BOOK_PAGES),
                        createdById: userId,
                    },
                    select: { id: true },
                });
                return { jobId: created.id, resumed: false };
            },
            { isolationLevel: "Serializable" },
        );

        return { ok: true, jobId: result.jobId, resumed: result.resumed };
    } catch (error) {
        // A serialization conflict means a concurrent start won the race.
        const active = await db.bookExtractionJob.findFirst({
            where: { bookId, status: { in: ["QUEUED", "EXTRACTING"] } },
            select: { id: true },
        });
        if (active) return { ok: true, jobId: active.id, resumed: true };
        throw error;
    }
}

/**
 * A PDF holding one chapter, uploaded from the chapter page. There is no table
 * of contents to read, so the job skips the outline pass and writes every page
 * into the chapter it was started from.
 */
export async function startChapterExtraction(
    bookId: string,
    bookChapterId: string,
    userId: string,
): Promise<StartResult> {
    const chapter = await db.bookChapter.findFirst({
        where: { id: bookChapterId, bookId },
        select: { id: true },
    });
    if (!chapter) return { ok: false, error: "That chapter no longer exists." };

    const loaded = await loadAiConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error };
    const { config } = loaded;

    const unsupported = await requireImageModel(config);
    if (unsupported) return { ok: false, error: unsupported };

    const key = bookChapterSourceKey(bookId, bookChapterId);
    const info = await readPdfInfo(await readKeyBytes(key)).catch(() => null);
    if (!info) {
        return {
            ok: false,
            error: "The chapter PDF could not be read. Upload it again.",
        };
    }
    if (!info.ok) return { ok: false, error: info.error };
    const pageCount = info.pageCount;

    try {
        const result = await db.$transaction(
            async (tx): Promise<{ jobId: string; resumed: boolean }> => {
                const active = await tx.bookExtractionJob.findFirst({
                    where: {
                        bookId,
                        status: { in: ["QUEUED", "EXTRACTING"] },
                    },
                    select: { id: true },
                });
                if (active) return { jobId: active.id, resumed: true };

                const created = await tx.bookExtractionJob.create({
                    data: {
                        bookId,
                        bookChapterId,
                        sourceKey: key,
                        status: "QUEUED",
                        provider: config.provider,
                        model: config.model,
                        totalPages: pageCount,
                        chunkSize: DEFAULT_CHUNK_PAGES,
                        tokenBudget: DEFAULT_TOKEN_BUDGET,
                        maxPages: Math.min(pageCount, MAX_BOOK_PAGES),
                        createdById: userId,
                    },
                    select: { id: true },
                });
                return { jobId: created.id, resumed: false };
            },
            { isolationLevel: "Serializable" },
        );

        return { ok: true, jobId: result.jobId, resumed: result.resumed };
    } catch (error) {
        const active = await db.bookExtractionJob.findFirst({
            where: { bookId, status: { in: ["QUEUED", "EXTRACTING"] } },
            select: { id: true },
        });
        if (active) return { ok: true, jobId: active.id, resumed: true };
        throw error;
    }
}

/* ------------------------------------------------------------------ */
/* Steps                                                               */
/* ------------------------------------------------------------------ */

const runningJobs = new Set<string>();

/**
 * Runs exactly one provider call: the outline for a fresh job, then one page
 * range per call. The caller loops until `phase` is `done`.
 */
export async function runExtractionStep(jobId: string): Promise<StepResult> {
    if (runningJobs.has(jobId)) {
        return stateOf(jobId, "A step for this extraction is already running.");
    }
    runningJobs.add(jobId);
    try {
        return await step(jobId);
    } finally {
        runningJobs.delete(jobId);
    }
}

async function step(jobId: string): Promise<StepResult> {
    const job = await db.bookExtractionJob.findUnique({
        where: { id: jobId },
        include: {
            chunks: { orderBy: { index: "asc" } },
            book: { select: { printedOffset: true } },
        },
    });
    if (!job) {
        return {
            ok: false,
            jobId,
            status: "FAILED",
            phase: "done",
            chunksDone: 0,
            chunksTotal: 0,
            tokensUsed: 0,
            error: "That extraction no longer exists.",
            warnings: [],
        };
    }
    if (TERMINAL.has(job.status as JobStatus)) {
        return stateOf(jobId);
    }

    const loaded = await loadAiConfig();
    if (!loaded.ok) {
        await failJob(jobId, loaded.error);
        return stateOf(jobId);
    }
    const { config } = loaded;

    if (!job.outline) {
        // The start route and the progress page can both reach this line in
        // separate module scopes, so the in-memory guard does not cover them.
        // Claiming on the row's own values lets exactly one run the setup.
        const claim = await db.bookExtractionJob.updateMany({
            where: {
                id: jobId,
                status: job.status,
                updatedAt: job.updatedAt,
            },
            data: { status: "EXTRACTING", startedAt: new Date() },
        });
        if (claim.count === 0) return stateOf(jobId);
        return job.bookChapterId
            ? runChapterSetupStep(job)
            : runOutlineStep(job.id, job.bookId, job.totalPages, config);
    }

    if (job.chunks.length === 0) {
        await failJob(
            jobId,
            "The chapter list was saved but no page ranges were queued. Resume the extraction to rebuild them.",
        );
        return stateOf(jobId);
    }

    if (job.tokensUsed >= job.tokenBudget) {
        await failJob(
            jobId,
            `The token budget of ${job.tokenBudget.toLocaleString("en-US")} ran out after ${job.chunksDone} of ${job.chunksTotal} page ranges. Raise the budget and resume, or extract fewer pages.`,
        );
        return stateOf(jobId);
    }

    const chunk = await claimChunk(job.chunks);
    if (!chunk) {
        await settleJob(job.id, job.chunks, job.warnings);
        return stateOf(jobId);
    }

    return runChunkStep(job, chunk, config);
}

async function stateOf(
    jobId: string,
    override?: string,
): Promise<StepResult> {
    const job = await db.bookExtractionJob.findUnique({
        where: { id: jobId },
        select: {
            id: true,
            status: true,
            chunksDone: true,
            chunksTotal: true,
            tokensUsed: true,
            error: true,
            warnings: true,
            outline: true,
        },
    });
    if (!job) {
        return {
            ok: false,
            jobId,
            status: "FAILED",
            phase: "done",
            chunksDone: 0,
            chunksTotal: 0,
            tokensUsed: 0,
            error: override ?? "That extraction no longer exists.",
            warnings: [],
        };
    }

    const status = job.status as JobStatus;
    return {
        ok: !override && status !== "FAILED",
        jobId: job.id,
        status,
        phase: TERMINAL.has(status)
            ? "done"
            : job.outline
              ? "content"
              : "outline",
        chunksDone: job.chunksDone,
        chunksTotal: job.chunksTotal,
        tokensUsed: job.tokensUsed,
        error: override ?? job.error,
        warnings: readWarnings(job.warnings).messages,
    };
}

/* ------------------------------------------------------------------ */
/* Setup: whole book (outline) or one chapter                          */
/* ------------------------------------------------------------------ */

async function runOutlineStep(
    jobId: string,
    bookId: string,
    totalPages: number,
    config: AiConfig,
): Promise<StepResult> {
    let source: Uint8Array;
    try {
        source = await sourceBytes(bookId, bookSourceKey(bookId));
    } catch {
        await failJob(
            jobId,
            "The uploaded PDF could not be read from storage. Upload it again.",
        );
        return stateOf(jobId);
    }

    let images: RenderedPage[];
    try {
        images = await renderPageImages(
            source,
            1,
            Math.min(PREVIEW_PAGES, totalPages),
            { scaleTo: OUTLINE_SCALE_TO },
        );
    } catch {
        images = [];
    }
    if (images.length === 0) {
        await failJob(jobId, RENDER_FAILED);
        return stateOf(jobId);
    }

    const result = await extractOutline(config, attachmentsOf(images), images.length);

    if (!result.ok) {
        await recordWarning(
            jobId,
            `The chapter list could not be read: ${result.error}`,
            1,
        );
        await failJob(jobId, result.error);
        return stateOf(jobId);
    }

    const outline = result.value;
    await saveChapters(bookId, outline);

    const renamed = await applyBookTitle(bookId, outline);
    if (renamed) {
        await recordWarning(
            jobId,
            `The book was renamed to “${renamed}” from its title page.`,
            0,
        );
    }

    const chunks = planChunks(totalPages, outline.contentStartPage);
    if (chunks.length === 0) {
        await failJob(
            jobId,
            "No pages were found after the table of contents, so there is nothing to extract.",
        );
        return stateOf(jobId);
    }

    await db.$transaction([
        db.bookExtractionChunk.createMany({
            data: chunks.map((chunk) => ({
                jobId,
                index: chunk.index,
                pageStart: chunk.pageStart,
                pageEnd: chunk.pageEnd,
            })),
        }),
        db.bookExtractionJob.update({
            where: { id: jobId },
            data: {
                status: "EXTRACTING",
                outline: JSON.parse(JSON.stringify(outline)),
                frontMatterEnd: Math.max(0, outline.contentStartPage - 1),
                chunksTotal: chunks.length,
                chunksDone: 0,
                tokensUsed: { increment: result.tokensUsed ?? 0 },
                startedAt: new Date(),
            },
        }),
        db.book.update({
            where: { id: bookId },
            data: {
                contentStartPage: outline.contentStartPage,
                printedOffset: outline.printedOffset,
                language: outline.language,
            },
        }),
    ]);

    return stateOf(jobId);
}

/**
 * A chapter job has nothing to detect: every page in its PDF belongs to the
 * chapter it was uploaded from.
 */
async function runChapterSetupStep(
    job: { id: string; bookId: string; bookChapterId: string | null },
): Promise<StepResult> {
    const chapter = await db.bookChapter.findFirst({
        where: { id: job.bookChapterId ?? "", bookId: job.bookId },
        select: { title: true, book: { select: { language: true } } },
    });
    if (!chapter) {
        await failJob(job.id, "That chapter no longer exists.");
        return stateOf(job.id);
    }

    const outline: BookOutline = {
        language: chapter.book.language,
        title: "",
        titleBn: "",
        coverPages: [],
        frontMatterPages: [],
        tocPages: [],
        junkPages: [],
        contentStartPage: 1,
        printedOffset: null,
        chapters: [
            {
                order: 1,
                label: "Chapter 1",
                title: chapter.title,
                tocPage: null,
                confidence: "high",
            },
        ],
    };

    let pageCount: number;
    try {
        const source = await sourceBytes(
            job.bookId,
            bookChapterSourceKey(job.bookId, job.bookChapterId ?? ""),
        );
        const info = await readPdfInfo(source);
        if (!info.ok) {
            await failJob(job.id, info.error);
            return stateOf(job.id);
        }
        pageCount = info.pageCount;
    } catch {
        await failJob(
            job.id,
            "The chapter PDF could not be read from storage. Upload it again.",
        );
        return stateOf(job.id);
    }

    const chunks = planChunks(pageCount, 1);
    if (chunks.length === 0) {
        await failJob(job.id, "That PDF has no pages to read.");
        return stateOf(job.id);
    }

    await db.$transaction([
        db.bookExtractionChunk.createMany({
            data: chunks.map((chunk) => ({
                jobId: job.id,
                index: chunk.index,
                pageStart: chunk.pageStart,
                pageEnd: chunk.pageEnd,
            })),
        }),
        db.bookExtractionJob.update({
            where: { id: job.id },
            data: {
                status: "EXTRACTING",
                outline: JSON.parse(JSON.stringify(outline)),
                frontMatterEnd: 0,
                totalPages: pageCount,
                chunksTotal: chunks.length,
                chunksDone: 0,
                startedAt: new Date(),
            },
        }),
    ]);

    return stateOf(job.id);
}

function chapterTitle(chapter: BookOutline["chapters"][number]) {
    const label = chapter.label.trim();
    const title = chapter.title.trim();
    if (!title) return label || `Chapter ${chapter.order}`;
    if (!label || title.toLowerCase().startsWith(label.toLowerCase())) {
        return title;
    }
    return `${label}: ${title}`;
}

/**
 * The title the model read off the cover replaces the subject name the form
 * pre-filled. Returns the new title when it changed, else null.
 */
async function applyBookTitle(bookId: string, outline: BookOutline) {
    const title = outline.title.trim();
    const titleBn = outline.titleBn.trim();
    if (!title && !titleBn) return null;

    const book = await db.book.findUnique({
        where: { id: bookId },
        select: { title: true, titleBn: true },
    });
    if (!book) return null;

    // A Bangla book is named in Bangla when the model found it that way.
    const nextTitle =
        outline.language === "BN" ? titleBn || title : title || titleBn;
    const nextTitleBn = titleBn || book.titleBn;
    if (book.title === nextTitle && book.titleBn === nextTitleBn) return null;

    await db.book.update({
        where: { id: bookId },
        data: { title: nextTitle.slice(0, 200), titleBn: nextTitleBn },
    });
    return nextTitle.slice(0, 200);
}

/**
 * Writes the outline's chapters. A chapter that already holds pages keeps its
 * title, so re-running the outline never undoes an edit.
 */
async function saveChapters(bookId: string, outline: BookOutline) {
    const existing = await db.bookChapter.findMany({
        where: { bookId },
        select: {
            id: true,
            order: true,
            _count: { select: { pages: true } },
        },
    });
    const byOrder = new Map(existing.map((row) => [row.order, row]));

    for (const [index, chapter] of outline.chapters.entries()) {
        const order = index + 1;
        const title = chapterTitle(chapter).slice(0, 200) || `Chapter ${order}`;
        const row = byOrder.get(order);

        if (!row) {
            await db.bookChapter.create({
                data: {
                    bookId,
                    order,
                    title,
                    tocPage: chapter.tocPage,
                },
            });
            continue;
        }

        if (row._count.pages === 0) {
            await db.bookChapter.update({
                where: { id: row.id },
                data: { title, tocPage: chapter.tocPage },
            });
        }
    }
}

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

type ChunkRow = {
    id: string;
    index: number;
    pageStart: number;
    pageEnd: number;
    status: BookChunkStatus;
    attempts: number;
    startedAt: Date | null;
};

type JobRow = {
    id: string;
    bookId: string;
    bookChapterId: string | null;
    sourceKey: string | null;
    book: { printedOffset: number | null };
    chunks: ChunkRow[];
    outline: Prisma.JsonValue | null;
};

function sourceKeyOf(job: JobRow) {
    return job.sourceKey ?? bookSourceKey(job.bookId);
}

async function claimChunk(chunks: ChunkRow[]) {
    const now = Date.now();

    for (const chunk of chunks) {
        // Batches run in page order: each one reads the chapter the batch before
        // it saved. A second worker that skipped a busy batch would number its
        // pages from a chapter the book had not reached yet, so it waits.
        if (chunk.status === "SUCCEEDED" || chunk.status === "SKIPPED") continue;

        const stale =
            chunk.status === "RUNNING" &&
            chunk.startedAt !== null &&
            now - chunk.startedAt.getTime() > STALE_RUNNING_MS;
        const retryable =
            chunk.status === "PENDING" ||
            (chunk.status === "FAILED" && chunk.attempts < MAX_ATTEMPTS);

        if (!stale && !retryable) return null;

        // Only one worker may move a chunk out of its idle state.
        const claim = await db.bookExtractionChunk.updateMany({
            where: {
                id: chunk.id,
                status: chunk.status,
                ...(stale && chunk.startedAt
                    ? { startedAt: chunk.startedAt }
                    : {}),
            },
            data: {
                status: "RUNNING",
                startedAt: new Date(),
                attempts: { increment: 1 },
                error: null,
            },
        });
        return claim.count === 1 ? chunk : null;
    }

    return null;
}

/**
 * The chapter the book had reached when this batch starts. Chunks run in page
 * order, so the last page saved before this batch is the best available anchor.
 */
async function chapterFloor(
    bookId: string,
    jobId: string,
    chunkIndex: number,
): Promise<number> {
    const [row, earlier] = await Promise.all([
        db.bookPage.findFirst({
            where: {
                chunkIndex: { lt: chunkIndex },
                pdfPage: { not: null },
                bookChapter: { bookId },
            },
            orderBy: { pdfPage: "desc" },
            select: { bookChapter: { select: { order: true } } },
        }),
        db.bookExtractionChunk.findMany({
            where: { jobId, index: { lt: chunkIndex }, status: "SUCCEEDED" },
            select: { rawOutput: true },
        }),
    ]);

    // The furthest chapter any earlier batch reached. Reading the saved pages
    // alone could go backwards if the super admin later edits or deletes them.
    let floor = row?.bookChapter.order ?? 1;
    for (const chunk of earlier) {
        const raw = chunk.rawOutput as ChunkContent | null;
        for (const start of raw?.chapterStarts ?? []) {
            if (start.chapter > floor) floor = start.chapter;
        }
    }
    return floor;
}

async function runChunkStep(
    job: JobRow,
    chunk: ChunkRow,
    config: AiConfig,
): Promise<StepResult> {
    const jobId = job.id;
    const outline = (job.outline ?? null) as BookOutline | null;
    if (!outline) {
        await failJob(jobId, "The chapter list is missing. Start the extraction again.");
        return stateOf(jobId);
    }

    const previous = job.chunks.find((row) => row.index === chunk.index - 1);
    // Chunks overlap by one page; the repeat is context, not new text.
    const contextPage =
        previous && previous.pageEnd === chunk.pageStart
            ? chunk.pageStart
            : null;

    const floorChapter = job.bookChapterId
        ? 1
        : await chapterFloor(job.bookId, jobId, chunk.index);

    let images: RenderedPage[] = [];
    try {
        const source = await sourceBytes(job.bookId, sourceKeyOf(job));
        images = await renderPageImages(source, chunk.pageStart, chunk.pageEnd, {
            scaleTo: CHUNK_SCALE_TO,
        });
    } catch {
        images = [];
    }

    let result: ExtractResult<ChunkContent>;
    if (images.length === 0) {
        result = { ok: false, error: RENDER_FAILED };
    } else {
        try {
            result = await extractContentChunk(config, attachmentsOf(images), {
                first: chunk.pageStart,
                last: chunk.pageEnd,
                chapters: outline.chapters,
                contextPage,
                floorChapter,
            });
        } catch {
            result = {
                ok: false,
                error: "The page range could not be prepared. Try again.",
            };
        }
    }

    const attempts = chunk.attempts + 1;

    if (!result.ok) {
        const exhausted = attempts >= MAX_ATTEMPTS;
        await db.bookExtractionChunk.update({
            where: { id: chunk.id },
            data: {
                status: exhausted ? "FAILED" : "PENDING",
                error: result.error.slice(0, 500),
                finishedAt: new Date(),
            },
        });
        const warnings = await recordWarning(
            jobId,
            `Pages ${chunk.pageStart}-${chunk.pageEnd}: ${result.error}`,
            1,
        );
        if (
            exhausted &&
            warnings.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES
        ) {
            await failJob(
                jobId,
                `Extraction stopped after ${MAX_CONSECUTIVE_FAILURES} page ranges failed in a row. ${result.error}`,
            );
        }
        return stateOf(jobId);
    }

    let saved: SavedPage[];
    try {
        saved = await writeChunkPages(
            job,
            chunk,
            result.value,
            contextPage,
            floorChapter,
        );
    } catch {
        await db.bookExtractionChunk.update({
            where: { id: chunk.id },
            data: {
                status: attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
                error: "These pages could not be saved.",
                finishedAt: new Date(),
            },
        });
        await recordWarning(
            jobId,
            `Pages ${chunk.pageStart}-${chunk.pageEnd} could not be saved.`,
            1,
        );
        return stateOf(jobId);
    }

    if (saved.some((page) => page.illustrations.length > 0)) {
        await drawIllustrations(jobId, job.bookId, images, saved);
    }

    await db.$transaction([
        db.bookExtractionChunk.update({
            where: { id: chunk.id },
            data: {
                status: "SUCCEEDED",
                tokensUsed: result.tokensUsed ?? 0,
                rawOutput: JSON.parse(JSON.stringify(result.value)),
                error: null,
                finishedAt: new Date(),
            },
        }),
        db.bookExtractionJob.update({
            where: { id: jobId },
            data: {
                chunksDone: { increment: 1 },
                tokensUsed: { increment: result.tokensUsed ?? 0 },
            },
        }),
    ]);

    await setConsecutiveFailures(jobId, 0);

    const delivered = new Set(result.value.pages.map((page) => page.page));
    const missing: number[] = [];
    for (let page = chunk.pageStart; page <= chunk.pageEnd; page += 1) {
        if (page !== contextPage && !delivered.has(page)) missing.push(page);
    }
    if (missing.length > 0) {
        await recordWarning(
            jobId,
            `Pages ${missing.join(", ")} came back empty. Check them in the book before publishing.`,
            0,
        );
    }

    return stateOf(jobId);
}

type ChapterRow = {
    id: string;
    order: number;
    pageStart: number | null;
    pageEnd: number | null;
    maxOrder: number;
};

async function loadChapters(
    tx: Prisma.TransactionClient,
    bookId: string,
): Promise<ChapterRow[]> {
    const rows = await tx.bookChapter.findMany({
        where: { bookId },
        orderBy: { order: "asc" },
        select: {
            id: true,
            order: true,
            pageStart: true,
            pageEnd: true,
            pages: {
                orderBy: { order: "desc" },
                take: 1,
                select: { order: true },
            },
        },
    });
    return rows.map((row) => ({
        id: row.id,
        order: row.order,
        pageStart: row.pageStart,
        pageEnd: row.pageEnd,
        maxOrder: row.pages[0]?.order ?? 0,
    }));
}

type SavedPage = {
    id: string;
    /** 1-indexed position inside the image list the model was sent. */
    sliceIndex: number;
    label: string;
    html: string;
    illustrations: PageIllustration[];
};

/**
 * One `BookPage` per page the model returned. Illustration markers stay in the
 * html until `drawIllustrations` has a crop for each of them.
 */
async function writeChunkPages(
    job: JobRow,
    chunk: ChunkRow,
    content: ChunkContent,
    contextPage: number | null,
    floorChapter: number,
): Promise<SavedPage[]> {
    return db.$transaction(async (tx) => {
        let chapters: ChapterRow[];
        if (job.bookChapterId) {
            const row = await tx.bookChapter.findFirst({
                where: { id: job.bookChapterId, bookId: job.bookId },
                select: {
                    id: true,
                    order: true,
                    pageStart: true,
                    pageEnd: true,
                    pages: {
                        orderBy: { order: "desc" },
                        take: 1,
                        select: { order: true },
                    },
                },
            });
            if (!row) throw new Error("Chapter missing.");
            chapters = [
                {
                    id: row.id,
                    order: row.order,
                    pageStart: row.pageStart,
                    pageEnd: row.pageEnd,
                    maxOrder: row.pages[0]?.order ?? 0,
                },
            ];
        } else {
            chapters = await loadChapters(tx, job.bookId);
            if (chapters.length === 0) {
                await tx.bookChapter.create({
                    data: { bookId: job.bookId, order: 1, title: "Contents" },
                });
                chapters = await loadChapters(tx, job.bookId);
            }
        }

        const nextOrder = new Map<string, number>(
            chapters.map((chapter) => [chapter.id, chapter.maxOrder]),
        );
        const pagesByChapter = new Map<string, { min: number; max: number }>();

        const starts = [...content.chapterStarts].sort(
            (a, b) => a.page - b.page,
        );
        const chapterAt = (number: number) => {
            let chosen = Math.max(1, floorChapter);
            for (const start of starts) {
                if (start.page <= number) chosen = start.chapter;
            }
            return chapters[
                Math.min(Math.max(chosen - 1, 0), chapters.length - 1)
            ];
        };

        const saved: SavedPage[] = [];
        for (const page of content.pages) {
            if (page.skip || page.page === contextPage) continue;
            const chapter = job.bookChapterId ? chapters[0] : chapterAt(page.page);
            const order = (nextOrder.get(chapter.id) ?? 0) + 1;
            nextOrder.set(chapter.id, order);

            const pdfPage = job.bookChapterId ? null : page.page;
            const offset = job.book.printedOffset;
            const pageNumber =
                pdfPage !== null && offset !== null ? pdfPage + offset : null;

            const created = await tx.bookPage.create({
                data: {
                    bookChapterId: chapter.id,
                    order,
                    pageNumber,
                    pdfPage,
                    html: page.html,
                    plainText: page.plainText,
                    source: "AI",
                    jobId: job.id,
                    chunkIndex: chunk.index,
                },
                select: { id: true },
            });

            saved.push({
                id: created.id,
                sliceIndex: page.page - chunk.pageStart + 1,
                label: pdfPage === null ? String(order) : String(pdfPage),
                html: page.html,
                illustrations: page.illustrations,
            });

            if (pdfPage !== null) {
                const range = pagesByChapter.get(chapter.id);
                pagesByChapter.set(chapter.id, {
                    min: range ? Math.min(range.min, pdfPage) : pdfPage,
                    max: range ? Math.max(range.max, pdfPage) : pdfPage,
                });
            }
        }

        for (const [chapterId, range] of pagesByChapter) {
            const chapter = chapters.find((row) => row.id === chapterId);
            if (!chapter || job.bookChapterId) continue;
            await tx.bookChapter.update({
                where: { id: chapterId },
                data: {
                    pageStart: chapter.pageStart
                        ? Math.min(chapter.pageStart, range.min)
                        : range.min,
                    pageEnd: chapter.pageEnd
                        ? Math.max(chapter.pageEnd, range.max)
                        : range.max,
                },
            });
        }

        return saved;
    });
}

/**
 * Cuts each picture out of the very image the model read, then swaps the marker
 * for the stored crop. A page whose image cannot be cut loses its markers
 * rather than failing the chunk.
 */
async function drawIllustrations(
    jobId: string,
    bookId: string,
    images: RenderedPage[],
    pages: SavedPage[],
) {
    const pictured = pages.filter((page) => page.illustrations.length > 0);
    if (pictured.length === 0) return;

    for (const page of pictured) {
        try {
            const image = images[page.sliceIndex - 1];
            if (!image) throw new Error("Page missing from the render.");

            const urls = new Map<number, string>();
            for (const illustration of page.illustrations) {
                const png = await cropImage(image.bytes, illustration.box);
                urls.set(
                    illustration.index,
                    await storePageImage(bookId, page.id, png),
                );
            }

            await db.bookPage.update({
                where: { id: page.id },
                data: { html: placePictures(page.html, urls) },
            });
        } catch {
            await db.bookPage.update({
                where: { id: page.id },
                data: { html: stripMarkers(page.html) },
            });
            await recordWarning(
                jobId,
                `The pictures on page ${page.label} could not be cut from the scan. Add them from the page editor.`,
                0,
            );
        }
    }
}

/* ------------------------------------------------------------------ */
/* Job bookkeeping                                                     */
/* ------------------------------------------------------------------ */

async function failJob(jobId: string, error: string) {
    await db.bookExtractionJob.updateMany({
        where: { id: jobId, status: { notIn: ["COMPLETED", "CANCELLED"] } },
        data: {
            status: "FAILED",
            error: error.slice(0, 500),
            finishedAt: new Date(),
        },
    });
}

async function settleJob(
    jobId: string,
    chunks: ChunkRow[],
    warningsValue: Prisma.JsonValue | null,
) {
    const warnings = readWarnings(warningsValue);
    if (warnings.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        await failJob(
            jobId,
            `Extraction stopped after ${MAX_CONSECUTIVE_FAILURES} page ranges failed in a row.`,
        );
        return;
    }

    const failed = chunks.filter((chunk) => chunk.status === "FAILED").length;
    if (failed > 0) {
        await recordWarning(
            jobId,
            `${failed} page range(s) could not be read. Retry them from the extraction page, then check the content.`,
            0,
        );
    }

    await db.bookExtractionJob.updateMany({
        where: { id: jobId, status: "EXTRACTING" },
        data: { status: "REVIEW", finishedAt: new Date() },
    });

    if (failed === 0) await releaseSource(jobId);
}

/**
 * The uploaded PDF is only needed while some range can still be read from it.
 * Once the job is finished with nothing left to retry, the file goes, so the
 * server never keeps a textbook it has already read. A failed range keeps the
 * source so Retry still works.
 */
async function releaseSource(jobId: string) {
    const job = await db.bookExtractionJob.findUnique({
        where: { id: jobId },
        select: {
            bookId: true,
            sourceKey: true,
            chunks: { select: { status: true } },
        },
    });
    if (!job) return;

    const unfinished = job.chunks.some(
        (chunk) =>
            chunk.status === "FAILED" ||
            chunk.status === "PENDING" ||
            chunk.status === "RUNNING",
    );
    if (unfinished) return;

    try {
        await deleteStoredPdf(job.sourceKey ?? bookSourceKey(job.bookId));
    } catch {
        return;
    }
    forgetBookSource(job.bookId);

    if (!job.sourceKey) {
        await db.book
            .update({
                where: { id: job.bookId },
                data: { sourceKey: null, sourceSize: null, sourceChecksum: null },
            })
            .catch(() => {});
    }
}

async function recordWarning(
    jobId: string,
    message: string,
    consecutiveDelta: number,
) {
    const job = await db.bookExtractionJob.findUnique({
        where: { id: jobId },
        select: { warnings: true },
    });
    const warnings = readWarnings(job?.warnings ?? null);
    const messages = [...warnings.messages, message.slice(0, 300)].slice(-20);
    const consecutiveFailures = Math.max(
        0,
        warnings.consecutiveFailures + consecutiveDelta,
    );

    await db.bookExtractionJob.updateMany({
        where: { id: jobId },
        data: {
            warnings: { messages, consecutiveFailures } as Prisma.InputJsonValue,
        },
    });
    return { messages, consecutiveFailures };
}

async function setConsecutiveFailures(jobId: string, value: number) {
    const job = await db.bookExtractionJob.findUnique({
        where: { id: jobId },
        select: { warnings: true },
    });
    const warnings = readWarnings(job?.warnings ?? null);
    if (warnings.consecutiveFailures === value) return;

    await db.bookExtractionJob.updateMany({
        where: { id: jobId },
        data: {
            warnings: {
                messages: warnings.messages,
                consecutiveFailures: value,
            } as Prisma.InputJsonValue,
        },
    });
}

/* ------------------------------------------------------------------ */
/* Resume and retry                                                    */
/* ------------------------------------------------------------------ */

export async function resumeBookExtraction(
    jobId: string,
    options: { tokenBudget?: number } = {},
): Promise<{ ok: true; jobId: string } | { ok: false; error: string }> {
    const job = await db.bookExtractionJob.findUnique({
        where: { id: jobId },
        select: {
            id: true,
            bookId: true,
            status: true,
            chunksTotal: true,
            tokenBudget: true,
        },
    });
    if (!job) return { ok: false, error: "That extraction no longer exists." };

    const status = job.status as JobStatus;
    if (status === "QUEUED" || status === "EXTRACTING") {
        return { ok: true, jobId };
    }
    if (status === "COMPLETED" || status === "CANCELLED") {
        return {
            ok: false,
            error: "That extraction already finished. Start a new one instead.",
        };
    }

    const active = await db.bookExtractionJob.findFirst({
        where: {
            bookId: job.bookId,
            status: { in: ["QUEUED", "EXTRACTING"] },
            NOT: { id: jobId },
        },
        select: { id: true },
    });
    if (active) {
        return {
            ok: false,
            error: "Another extraction is already running for this book.",
        };
    }

    const budget = options.tokenBudget ?? job.tokenBudget;
    await db.bookExtractionJob.update({
        where: { id: jobId },
        data: {
            status: job.chunksTotal > 0 ? "EXTRACTING" : "QUEUED",
            error: null,
            finishedAt: null,
            tokenBudget: Math.max(job.tokenBudget, budget),
            warnings: { messages: [], consecutiveFailures: 0 },
        },
    });
    return { ok: true, jobId };
}

/** Puts one page range back in the queue after its retries ran out. */
export async function retryExtractionChunk(jobId: string, index: number) {
    const chunk = await db.bookExtractionChunk.findUnique({
        where: { jobId_index: { jobId, index } },
        select: { id: true, pageStart: true, pageEnd: true },
    });
    if (!chunk) {
        return { ok: false as const, error: "That page range no longer exists." };
    }

    await db.$transaction([
        db.bookExtractionChunk.update({
            where: { id: chunk.id },
            data: {
                status: "PENDING",
                attempts: 0,
                error: null,
                startedAt: null,
                finishedAt: null,
            },
        }),
        db.bookExtractionJob.update({
            where: { id: jobId },
            data: {
                status: "EXTRACTING",
                error: null,
                finishedAt: null,
                warnings: { messages: [], consecutiveFailures: 0 },
            },
        }),
    ]);

    return { ok: true as const, jobId, pageStart: chunk.pageStart, pageEnd: chunk.pageEnd };
}

/**
 * Fallback driver for a closed browser: nudges a job that has made no progress
 * for five minutes. Returns the job it worked on, if any.
 */
export async function continueStalledJobs(): Promise<{
    ran: string[];
    skipped: number;
}> {
    const cutoff = new Date(Date.now() - STALE_RUNNING_MS);
    const jobs = await db.bookExtractionJob.findMany({
        where: { status: "EXTRACTING", updatedAt: { lt: cutoff } },
        orderBy: { updatedAt: "asc" },
        take: 3,
        select: { id: true },
    });

    const ran: string[] = [];
    for (const job of jobs) {
        try {
            await runExtractionStep(job.id);
            ran.push(job.id);
        } catch {
            // The next run picks it up again.
        }
    }
    return { ran, skipped: jobs.length - ran.length };
}
