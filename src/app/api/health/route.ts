import { constants } from "node:fs";
import { access, mkdir } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const JOB_NAME = "subscriptions";
const JOB_MAX_AGE_HOURS = 36;

type CheckStatus = "ok" | "degraded" | "unknown";

async function databaseCheck() {
  const startedAt = Date.now();
  try {
    await db.$queryRaw`SELECT 1`;
    return { status: "ok" as CheckStatus, latencyMs: Date.now() - startedAt };
  } catch (error) {
    logger.error("Health check: database unreachable", error);
    return { status: "degraded" as CheckStatus, latencyMs: Date.now() - startedAt };
  }
}

async function storageCheck() {
  const dir = path.join(process.cwd(), "public", "uploads");
  try {
    await mkdir(dir, { recursive: true });
    await access(dir, constants.W_OK);
    return { status: "ok" as CheckStatus };
  } catch (error) {
    logger.error("Health check: uploads directory is not writable", error);
    return { status: "degraded" as CheckStatus };
  }
}

async function jobsCheck() {
  try {
    const lastRun = await db.jobRun.findFirst({
      where: { job: JOB_NAME },
      orderBy: { startedAt: "desc" },
      select: { status: true, startedAt: true, finishedAt: true },
    });

    if (!lastRun) {
      return { status: "unknown" as CheckStatus, job: JOB_NAME, lastRunAt: null };
    }

    const ageHours = Math.round(
      (Date.now() - lastRun.startedAt.getTime()) / (60 * 60 * 1000),
    );
    const stale = ageHours > JOB_MAX_AGE_HOURS;
    const failed = lastRun.status === "failed";

    return {
      status: failed || stale ? ("degraded" as CheckStatus) : ("ok" as CheckStatus),
      job: JOB_NAME,
      lastStatus: lastRun.status,
      lastRunAt: lastRun.startedAt.toISOString(),
      ageHours,
      maxAgeHours: JOB_MAX_AGE_HOURS,
    };
  } catch (error) {
    logger.error("Health check: job history unreadable", error);
    return { status: "degraded" as CheckStatus, job: JOB_NAME };
  }
}

export async function GET() {
  const checkedAt = new Date().toISOString();

  const [database, storage, jobs] = await Promise.all([
    databaseCheck(),
    storageCheck(),
    jobsCheck(),
  ]);

  const degraded =
    database.status === "degraded" ||
    storage.status === "degraded" ||
    jobs.status === "degraded";

  return NextResponse.json(
    {
      status: degraded ? "degraded" : "ok",
      checks: { database, storage, jobs },
      checkedAt,
    },
    {
      status: degraded ? 503 : 200,
      headers: { "cache-control": "no-store" },
    },
  );
}
