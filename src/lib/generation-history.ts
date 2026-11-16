import type { GenerationRunSummary } from "@/components/generation/generate-panel";
import { db } from "@/lib/db";

type StoredGeneration = {
  label?: string;
  type?: "CQ" | "MCQ";
  questions?: unknown[];
  source?: string;
  webSearchUsed?: boolean;
};

/** The picker's "Recent runs" list, already formatted for the client. */
export async function listRecentGenerations(
  institutionId: string | null,
  take = 10,
): Promise<GenerationRunSummary[]> {
  const jobs = await db.aiJob.findMany({
    where: { institutionId, kind: "GENERATE_QUESTIONS" },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, status: true, output: true, createdAt: true },
  });

  return jobs.map((job) => {
    const output = (job.output ?? {}) as StoredGeneration;
    return {
      id: job.id,
      label: output.label ?? "Questions",
      type: output.type ?? "CQ",
      questions: Array.isArray(output.questions) ? output.questions.length : 0,
      status:
        job.status === "SUCCEEDED" || job.status === "FAILED"
          ? job.status
          : "PROCESSING",
      when: new Intl.DateTimeFormat("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(job.createdAt),
      source: output.source === "curriculum" ? "curriculum" : "book",
      webSearch: output.webSearchUsed === true,
    };
  });
}
