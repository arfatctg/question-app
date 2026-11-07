import { after, NextResponse } from "next/server";
import {
    runExtractionStep,
    startBookExtraction,
} from "@/lib/books/extraction-runner";
import { bookAdminRequest } from "@/lib/books/route-guard";
import { checkRateLimit, RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ bookId: string }> };

export async function POST(request: Request, context: RouteContext) {
    const guard = await bookAdminRequest(request);
    if (!guard.ok) return guard.response;

    const { bookId } = await context.params;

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

    let started;
    try {
        started = await startBookExtraction(bookId, guard.session.user.id);
    } catch (error) {
        logger.error("books.extract.start_failed", error);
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
            logger.error("books.extract.first_step_failed", error);
        }
    });

    return NextResponse.json({
        ok: true,
        jobId: started.jobId,
        resumed: started.resumed,
    });
}
