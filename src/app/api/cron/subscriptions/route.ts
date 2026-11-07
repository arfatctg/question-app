import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { runSubscriptionJobs } from "@/lib/subscription-jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function authorized(request: Request, secret: string) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const given = Buffer.from(token);
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  const secret = env().CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "The subscription job is not configured." },
      { status: 503 },
    );
  }
  if (!authorized(request, secret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const result = await runSubscriptionJobs();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    logger.error("subscription.jobs.route_failed", error);
    return NextResponse.json(
      { error: "The subscription job could not run." },
      { status: 500 },
    );
  }
}
