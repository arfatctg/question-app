import { NextResponse } from "next/server";
import { runExtractionStep } from "@/lib/books/extraction-runner";
import { bookAdminRequest } from "@/lib/books/route-guard";
import { checkRateLimit, RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ jobId: string }> };

/** One provider call per request; the extraction page calls this until it stops. */
export async function POST(request: Request, context: RouteContext) {
    const guard = await bookAdminRequest(request);
    if (!guard.ok) return guard.response;

    const { jobId } = await context.params;

    const limit = checkRateLimit(
        `book-step:${guard.session.user.id}`,
        RATE_LIMITS.bookStep,
    );
    if (!limit.ok) {
        const seconds = retryAfterSeconds(limit);
        return NextResponse.json(
            { error: `Too many steps at once. Try again in ${seconds} seconds.` },
            { status: 429, headers: { "Retry-After": String(seconds) } },
        );
    }

    try {
        const result = await runExtractionStep(jobId);
        return NextResponse.json(result);
    } catch (error) {
        logger.error("books.extract.step_failed", error);
        return NextResponse.json(
            {
                ok: false,
                jobId,
                status: "FAILED",
                phase: "done",
                chunksDone: 0,
                chunksTotal: 0,
                tokensUsed: 0,
                error: "That step could not run. Try Resume in a moment.",
                warnings: [],
            },
            { status: 500 },
        );
    }
}
