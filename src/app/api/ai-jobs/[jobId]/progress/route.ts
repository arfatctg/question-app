import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { canMaster } from "@/lib/session";
import { getTenantContext } from "@/lib/tenant";

export type GenerationProgress = {
  done: number;
  total: number;
  produced: number;
  target: number;
  label?: string;
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const { jobId } = await context.params;
  const session = await auth();
  const isMaster = canMaster(session, PERMISSIONS.questionGenerate);
  const tenant = isMaster ? null : await getTenantContext();
  if (!isMaster && !tenant) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const job = await db.aiJob.findFirst({
    where: {
      id: jobId,
      kind: "GENERATE_QUESTIONS",
      ...(isMaster
        ? { institutionId: null }
        : { institutionId: tenant!.institution.id }),
    },
    select: {
      status: true,
      error: true,
      output: true,
    },
  });

  if (!job) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const output = (job.output ?? {}) as {
    progress?: GenerationProgress;
    questions?: unknown[];
  };

  return NextResponse.json(
    {
      status: job.status,
      error: job.error,
      progress: output.progress ?? null,
      produced: Array.isArray(output.questions) ? output.questions.length : 0,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
