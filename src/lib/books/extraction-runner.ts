import { Prisma, type BookChunkStatus } from "@prisma/client";
import { db } from "@/lib/db";
import {
    loadAiConfig,
    pdfCapability,
    type AiConfig,
} from "@/lib/ai/provider";
import {
    extractContentChunk,
    extractOutline,
    type BookOutline,
    type ChunkContent,
    type ExtractResult,
} from "@/lib/ai/book-extract";
import {
    DEFAULT_CHUNK_PAGES,
    MAX_BOOK_PAGES,
    planChunks,
} from "@/lib/books/chunking";
import { readPdfInfo, readSourceBytes, slicePdfBytes } from "@/lib/books/pdf";

/** Pages read in the single outline call. */
export const PREVIEW_PAGES = 30;
export const DEFAULT_TOKEN_BUDGET = 1_500_000;

/** One initial attempt plus two retries for a page range that fails. */
const MAX_ATTEMPTS = 3;
const MAX_CONSECUTIVE_FAILURES = 3;
const STALE_RUNNING_MS = 5 * 60 * 1000;
const SOURCE_CACHE_BYTES = 60 * 1024 * 1024;
const MAX_ROWS_PER_CHUNK = 800;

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
/* Source PDF cache (one book at a time)                               */
/* ------------------------------------------------------------------ */

let cachedSource: { bookId: string; bytes: Uint8Array; at: number } | null =
    null;

async function sourceBytes(bookId: string): Promise<Uint8Array> {
    if (
        cachedSource &&
        cachedSource.bookId === bookId &&
        Date.now() - cachedSource.at < 10 * 60 * 1000
    ) {
        return cachedSource.bytes;
    }
    const bytes = await readSourceBytes(bookId);
    cachedSource =
        bytes.byteLength <= SOURCE_CACHE_BYTES
            ? { bookId, bytes, at: Date.now() }
            : null;
    return bytes;
}

export function forgetBookSource(bookId: string) {
    if (cachedSource?.bookId === bookId) cachedSource = null;
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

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

    const capability = await pdfCapability(config);
    if (capability !== "native") {
        return {
            ok: false,
            error: `"${config.model}" does not read PDF pages itself, so headings and bold text would be lost. Choose a model that reads PDFs, such as google/gemini-2.5-flash, in Settings.`,
        };
    }

    let pageCount = book.pageCount;
    if (!pageCount) {
        const info = await readPdfInfo(await sourceBytes(bookId));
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
        include: { chunks: { orderBy: { index: "asc" } } },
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
        // Claiming on the row's own values lets exactly one run the outline.
        const claim = await db.bookExtractionJob.updateMany({
            where: {
                id: jobId,
                status: job.status,
                updatedAt: job.updatedAt,
            },
            data: { status: "EXTRACTING", startedAt: new Date() },
        });
        if (claim.count === 0) return stateOf(jobId);
        return runOutlineStep(job.id, job.bookId, job.totalPages, config);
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

    return runChunkStep(job.id, job.bookId, job.chunks, chunk, config);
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
/* Outline                                                             */
/* ------------------------------------------------------------------ */

async function runOutlineStep(
    jobId: string,
    bookId: string,
    totalPages: number,
    config: AiConfig,
): Promise<StepResult> {
    let previewed: number;
    let bytes: Uint8Array;
    try {
        const source = await sourceBytes(bookId);
        previewed = Math.min(PREVIEW_PAGES, totalPages);
        bytes = await slicePdfBytes(source, 1, previewed);
    } catch {
        await failJob(
            jobId,
            "The uploaded PDF could not be read from storage. Upload it again.",
        );
        return stateOf(jobId);
    }

    const result = await extractOutline(
        config,
        { bytes, mimeType: "application/pdf", fileName: "book.pdf" },
        previewed,
    );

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
 * Writes the outline's chapters. A chapter that already holds reviewed text
 * keeps its title, so re-running the outline never undoes an edit.
 */
async function saveChapters(bookId: string, outline: BookOutline) {
    const existing = await db.bookChapter.findMany({
        where: { bookId },
        select: {
            id: true,
            order: true,
            _count: { select: { contents: true } },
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

        if (row._count.contents === 0) {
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
        db.bookContent.findFirst({
            where: {
                chunkIndex: { lt: chunkIndex },
                pageNumber: { not: null },
                bookChapter: { bookId },
            },
            orderBy: { pageNumber: "desc" },
            select: { bookChapter: { select: { order: true } } },
        }),
        db.bookExtractionChunk.findMany({
            where: { jobId, index: { lt: chunkIndex }, status: "SUCCEEDED" },
            select: { rawOutput: true },
        }),
    ]);

    // The furthest chapter any earlier batch reached. Reading the saved rows
    // alone would go backwards if the super admin later edits or deletes them.
    let floor = row?.bookChapter.order ?? 1;
    for (const chunk of earlier) {
        const raw = chunk.rawOutput as ChunkContent | null;
        for (const page of raw?.pages ?? []) {
            for (const block of page.blocks ?? []) {
                if (block.chapter > floor) floor = block.chapter;
            }
        }
    }
    return floor;
}

async function runChunkStep(
    jobId: string,
    bookId: string,
    chunks: ChunkRow[],
    chunk: ChunkRow,
    config: AiConfig,
): Promise<StepResult> {
    const job = await db.bookExtractionJob.findUnique({
        where: { id: jobId },
        select: { outline: true },
    });
    const outline = (job?.outline ?? null) as BookOutline | null;
    if (!outline) {
        await failJob(jobId, "The chapter list is missing. Start the extraction again.");
        return stateOf(jobId);
    }

    const previous = chunks.find((row) => row.index === chunk.index - 1);
    // Chunks overlap by one page; the repeat is context, not new text.
    const contextPage =
        previous && previous.pageEnd === chunk.pageStart
            ? chunk.pageStart
            : null;

    let result: ExtractResult<ChunkContent>;
    try {
        const source = await sourceBytes(bookId);
        const bytes = await slicePdfBytes(
            source,
            chunk.pageStart,
            chunk.pageEnd,
        );
        result = await extractContentChunk(
            config,
            { bytes, mimeType: "application/pdf", fileName: "book.pdf" },
            {
                first: chunk.pageStart,
                last: chunk.pageEnd,
                chapters: outline.chapters,
                contextPage,
                floorChapter: await chapterFloor(bookId, jobId, chunk.index),
            },
        );
    } catch {
        result = {
            ok: false as const,
            error: "The page range could not be prepared. Try again.",
        };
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

    try {
        await writeChunkContent(jobId, bookId, chunk, result.value, contextPage);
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
            contents: {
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
        maxOrder: row.contents[0]?.order ?? 0,
    }));
}

async function writeChunkContent(
    jobId: string,
    bookId: string,
    chunk: ChunkRow,
    content: ChunkContent,
    contextPage: number | null,
) {
    await db.$transaction(async (tx) => {
        let chapters = await loadChapters(tx, bookId);
        if (chapters.length === 0) {
            await tx.bookChapter.create({
                data: { bookId, order: 1, title: "Contents" },
            });
            chapters = await loadChapters(tx, bookId);
        }

        const chapterAt = (index: number) =>
            chapters[
                Math.min(Math.max(index - 1, 0), chapters.length - 1)
            ];
        const nextOrder = new Map<string, number>(
            chapters.map((chapter) => [chapter.id, chapter.maxOrder]),
        );
        const pagesByChapter = new Map<
            string,
            { min: number; max: number }
        >();

        const newPages = content.pages.filter(
            (page) => page.page !== contextPage,
        );
        const entries: {
            page: number;
            chapter: number;
            kind: string;
            html: string;
            plainText: string;
        }[] = [];
        for (const page of newPages) {
            if (page.skip) continue;
            for (const block of page.blocks) {
                entries.push({
                    page: page.page,
                    chapter: block.chapter,
                    kind: block.kind,
                    html: block.html,
                    plainText: block.plainText,
                });
            }
        }

        let start = 0;
        const first = entries[0];
        if (content.continuesFromPrevious && first) {
            const chapter = chapterAt(first.chapter);
            const tail = await tx.bookContent.findFirst({
                where: {
                    bookChapterId: chapter.id,
                    chunkIndex: chunk.index - 1,
                },
                orderBy: { order: "desc" },
                select: { id: true, html: true, plainText: true },
            });
            if (tail) {
                await tx.bookContent.update({
                    where: { id: tail.id },
                    data: {
                        html: `${tail.html} ${first.html}`,
                        plainText: `${tail.plainText} ${first.plainText}`.trim(),
                    },
                });
                start = 1;
            }
        }

        const rows: Prisma.BookContentCreateManyInput[] = [];
        for (const entry of entries.slice(start)) {
            const chapter = chapterAt(entry.chapter);
            const order = (nextOrder.get(chapter.id) ?? 0) + 1;
            nextOrder.set(chapter.id, order);

            const range = pagesByChapter.get(chapter.id);
            pagesByChapter.set(chapter.id, {
                min: range ? Math.min(range.min, entry.page) : entry.page,
                max: range ? Math.max(range.max, entry.page) : entry.page,
            });

            rows.push({
                bookChapterId: chapter.id,
                order,
                kind: entry.kind as Prisma.BookContentCreateManyInput["kind"],
                html: entry.html,
                plainText: entry.plainText,
                pageNumber: entry.page,
                source: "AI",
                jobId,
                chunkIndex: chunk.index,
            });
            if (rows.length >= MAX_ROWS_PER_CHUNK) break;
        }

        if (rows.length > 0) {
            await tx.bookContent.createMany({ data: rows });
        }

        for (const [chapterId, range] of pagesByChapter) {
            const chapter = chapters.find((row) => row.id === chapterId);
            if (!chapter) continue;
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
    });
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
