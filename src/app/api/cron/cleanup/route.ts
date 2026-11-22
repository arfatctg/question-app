import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { purgeScanImages, purgeUnlistedQuestions } from "@/lib/cleanup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function authorized(request: Request, secret: string) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const given = Buffer.from(token);
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Drops paper-only scan questions and old scan images once they are 30 days old. */
export async function GET(request: Request) {
  const secret = env().CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "The cleanup job is not configured." },
      { status: 503 },
    );
  }
  if (!authorized(request, secret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const questions = await purgeUnlistedQuestions();
    const images = await purgeScanImages();
    return NextResponse.json({ ok: true, questions, images });
  } catch (error) {
    logger.error("cleanup.route_failed", error);
    return NextResponse.json(
      { error: "The cleanup job could not run." },
      { status: 500 },
    );
  }
}
