import { NextResponse } from "next/server";

import { jobSnapshot, runBackupStep } from "@/lib/backup/exporter";
import { restoreSnapshot, runRestoreStep } from "@/lib/backup/restorer";
import {
  requireTransferWriteAccess,
  transferJobRequest,
} from "@/lib/backup/route-guard";
import { logger } from "@/lib/logger";
import { checkRateLimit, RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ jobId: string }> };

/** One chunk per request; the job page keeps calling until the job is terminal. */
export async function POST(request: Request, context: RouteContext) {
  const { jobId } = await context.params;
  const guard = await transferJobRequest(request, jobId);
  if (!guard.ok) return guard.response;

  const limit = checkRateLimit(
    `transfer-step:${guard.actorId}`,
    RATE_LIMITS.transferStep,
  );
  if (!limit.ok) {
    const seconds = retryAfterSeconds(limit);
    return NextResponse.json(
      { error: `Too many steps at once. Try again in ${seconds} seconds.` },
      { status: 429, headers: { "Retry-After": String(seconds) } },
    );
  }

  const { job } = guard;
  const done =
    job.status === "SUCCEEDED" ||
    job.status === "FAILED" ||
    job.status === "CANCELLED";

  if (job.kind === "RESTORE") {
    if (done) return NextResponse.json(restoreSnapshot(job));

    // An upload that was never started has no preflight, no safety copy and no
    // acknowledgement — stepping it here would restore without any of them.
    if (job.totalSteps === 0) {
      return NextResponse.json(
        { error: "This restore has not been started." },
        { status: 409 },
      );
    }

    const write = await requireTransferWriteAccess(job.institutionId);
    if (!write.ok) return write.response;

    try {
      return NextResponse.json(await runRestoreStep(jobId));
    } catch (error) {
      logger.error("restore.step_failed", error, { jobId });
      return NextResponse.json(
        { error: "That step could not run. Try Resume in a moment." },
        { status: 500 },
      );
    }
  }

  if (done) return NextResponse.json(jobSnapshot(job));

  try {
    return NextResponse.json(await runBackupStep(jobId));
  } catch (error) {
    logger.error("backup.step_failed", error, { jobId });
    return NextResponse.json(
      { error: "That step could not run. Try Resume in a moment." },
      { status: 500 },
    );
  }
}
