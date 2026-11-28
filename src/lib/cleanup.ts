import { unlink } from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { ExtractionOutput, ExtractionPage } from "@/lib/ai/extract";

/** Paper-only scan questions and their images live 30 days past their scan. */
export const SCAN_RETENTION_DAYS = 30;

function cutoff(now: Date) {
  return new Date(now.getTime() - SCAN_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Removes hidden questions no paper references any more. Referenced rows are
 * never touched, even when their paper was deleted, so nothing a paper prints
 * can disappear underneath it.
 */
export async function purgeUnlistedQuestions(now = new Date()) {
  const result = await db.question.deleteMany({
    where: {
      unlisted: true,
      createdAt: { lt: cutoff(now) },
      paperItems: { none: {} },
    },
  });
  return result.count;
}

function storedKey(key: unknown): string | null {
  if (typeof key !== "string") return null;
  if (!key.startsWith("uploads/extractions/")) return null;
  if (key.split("/").some((part) => part === ".." || part === "")) return null;
  return key;
}

/**
 * Deletes the uploaded page images of old scans and drops their keys. The
 * extracted questions stay, so the papers and the reviewer keep working.
 */
export async function purgeScanImages(now = new Date()) {
  const jobs = await db.aiJob.findMany({
    where: {
      kind: { in: ["EXTRACT_IMAGE", "EXTRACT_PDF", "SCAN_PRIMARY"] },
      createdAt: { lt: cutoff(now) },
    },
    select: { id: true, output: true },
  });

  let removed = 0;
  for (const job of jobs) {
    const output = (job.output ?? {}) as Partial<ExtractionOutput>;
    if (!Array.isArray(output.pages)) continue;

    let changed = false;
    const pages: ExtractionPage[] = [];
    for (const page of output.pages) {
      const key = storedKey(page.key);
      if (!key) {
        pages.push(page);
        continue;
      }
      try {
        await unlink(path.join(process.cwd(), "public", ...key.split("/")));
        removed += 1;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "ENOENT") {
          logger.warn("cleanup.scan_image_unlink_failed", { jobId: job.id, key });
          pages.push(page);
          continue;
        }
      }
      const next: ExtractionPage = { ...page };
      delete next.key;
      delete next.url;
      pages.push(next);
      changed = true;
    }

    if (!changed) continue;
    await db.aiJob.update({
      where: { id: job.id },
      data: {
        output: {
          ...output,
          pages,
        } as unknown as Prisma.InputJsonValue,
      },
    });
  }

  return removed;
}
