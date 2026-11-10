import { createHash } from "node:crypto";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { DataTransferJob } from "@prisma/client";

import packageJson from "../../../package.json";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";

import { MODELS, scopeWhere, writePlan, type PlannedModel } from "./categories";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  backupFileName,
  serializeLine,
} from "./format";
import {
  backupFileSize,
  ensureBackupDir,
  readLineChunk,
  removeBackupFile,
  resolveBackupPath,
} from "./reader";
import type {
  BackupCategoryKey,
  BackupHeader,
  BackupModelSpec,
  EndLine,
  MediaLine,
  Row,
  TransferTarget,
  UserLine,
} from "./types";

const ROW_CHUNK = 400;
const MEDIA_CHUNK = 10;
const UPLOAD_ROOT = path.join(process.cwd(), "public", "uploads");

const KEEP_INSTITUTION_BACKUPS = 5;
const KEEP_PLATFORM_BACKUPS = 3;

type ModelDelegate = {
  findMany(args?: unknown): Promise<Row[]>;
  count(args?: unknown): Promise<number>;
};

function modelDelegate(spec: BackupModelSpec): ModelDelegate {
  const client = db as unknown as Record<string, ModelDelegate | undefined>;
  const delegate = client[spec.delegate];
  if (!delegate) throw new Error(`Unknown Prisma delegate: ${spec.delegate}`);
  return delegate;
}

export type BackupCursor = {
  phase: "rows" | "media" | "finish";
  index: number;
  lastKey: string | null;
  mediaOffset: number;
};

export type BackupMeta = {
  warnings: string[];
  institutionName?: string;
  mediaFiles?: number;
  mediaBytes?: number;
  planned?: Record<string, number>;
};

export type JobSnapshot = {
  id: string;
  kind: DataTransferJob["kind"];
  status: DataTransferJob["status"];
  phase: string;
  scope: string;
  doneSteps: number;
  totalSteps: number;
  counts: Record<string, number>;
  warnings: string[];
  error: string | null;
  fileName: string | null;
  fileSize: number | null;
  downloadReady: boolean;
};

export function jobSnapshot(job: DataTransferJob): JobSnapshot {
  const meta = metaOf(job);
  return {
    id: job.id,
    kind: job.kind,
    status: job.status,
    phase: job.phase,
    scope: job.scope,
    doneSteps: job.doneSteps,
    totalSteps: job.totalSteps,
    counts: (job.rowCounts ?? {}) as Record<string, number>,
    warnings: meta.warnings,
    error: job.error,
    fileName: job.fileName,
    fileSize: job.fileSize,
    downloadReady:
      job.kind === "BACKUP" && job.status === "SUCCEEDED" && Boolean(job.filePath),
  };
}

function metaOf(job: DataTransferJob): BackupMeta {
  const raw = (job.meta ?? {}) as Partial<BackupMeta>;
  return {
    ...raw,
    warnings: Array.isArray(raw.warnings) ? raw.warnings : [],
  };
}

function cursorOf(job: DataTransferJob): BackupCursor {
  const raw = (job.cursor ?? {}) as Partial<BackupCursor>;
  return {
    phase: raw.phase === "media" || raw.phase === "finish" ? raw.phase : "rows",
    index: typeof raw.index === "number" ? raw.index : 0,
    lastKey: typeof raw.lastKey === "string" ? raw.lastKey : null,
    mediaOffset: typeof raw.mediaOffset === "number" ? raw.mediaOffset : 0,
  };
}

export function jobTarget(job: DataTransferJob): TransferTarget {
  return {
    scope: job.scope === "PLATFORM" ? "PLATFORM" : "INSTITUTION",
    institutionId: job.institutionId,
  };
}

export function jobCategories(job: DataTransferJob): BackupCategoryKey[] {
  return Array.isArray(job.categories) ? (job.categories as BackupCategoryKey[]) : [];
}

function archiveKey(jobId: string, institutionId: string | null) {
  return `${institutionId ?? "platform"}/${jobId}.qab.jsonl`;
}

function mediaIndexKey(jobId: string, institutionId: string | null) {
  return `${institutionId ?? "platform"}/${jobId}.media.jsonl`;
}

function selectFor(spec: BackupModelSpec) {
  const select: Record<string, unknown> = {};
  for (const field of spec.fields) select[field] = true;
  if (spec.embed === "questionMedia") {
    select.media = {
      select: { mediaId: true, role: true, order: true },
      orderBy: { order: "asc" },
    };
  }
  if (spec.embed === "rolePermissions") {
    select.permissions = { select: { permissionId: true, scope: true } };
  }
  return select;
}

async function appendLines(key: string, lines: string[]) {
  if (lines.length === 0) return;
  await appendFile(resolveBackupPath(key), lines.join(""), "utf8");
}

async function countRows(target: TransferTarget, categories: BackupCategoryKey[]) {
  const counts: Record<string, number> = {};

  for (const { category, model } of writePlan(target.scope, categories)) {
    const count = await modelDelegate(MODELS[model]).count({
      where: scopeWhere(model, category, target),
    });
    counts[category] = (counts[category] ?? 0) + count;
  }

  return counts;
}

const UPLOAD_REFERENCE =
  /\/uploads\/((?:questions|institutions|books)\/[A-Za-z0-9][A-Za-z0-9._/-]*)/g;

function mediaKeyFromUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const match = /^\/uploads\/((?:questions|institutions|books)\/[A-Za-z0-9][A-Za-z0-9._/-]*)/.exec(
    url,
  );
  return match?.[1]?.split(/[?#]/)[0] ?? null;
}

/** Upload paths a row points at, so the media phase can embed the files. */
function mediaKeysForRow(model: BackupModelSpec["key"], row: Row): string[] {
  if (model === "media") {
    return typeof row.key === "string" ? [row.key] : [];
  }
  if (model === "institution") {
    const key = mediaKeyFromUrl(row.logoUrl);
    return key ? [key] : [];
  }
  if (model === "bookPage" && typeof row.html === "string") {
    const keys: string[] = [];
    for (const match of row.html.matchAll(UPLOAD_REFERENCE)) {
      const key = match[1]?.split(/[?#]/)[0];
      if (key) keys.push(key);
    }
    return keys;
  }
  return [];
}

export type StartBackupInput = {
  target: TransferTarget;
  categories: BackupCategoryKey[];
  actorId: string | null;
  label: string;
};

export async function startBackupJob(input: StartBackupInput) {
  const { target, categories, actorId, label } = input;

  if (target.scope === "INSTITUTION" && !target.institutionId) {
    throw new Error("An institution backup needs an institution.");
  }

  const planned = await countRows(target, categories);
  const rowChunks = Object.values(planned).reduce(
    (total, value) => total + Math.ceil(value / ROW_CHUNK),
    0,
  );
  const totalSteps = rowChunks + 2;

  const createdAt = new Date();
  const fileName = backupFileName(label, createdAt);
  const job = await db.dataTransferJob.create({
    data: {
      kind: "BACKUP",
      status: "QUEUED",
      scope: target.scope,
      institutionId: target.institutionId,
      categories,
      phase: "rows",
      totalSteps,
      doneSteps: 1,
      cursor: {
        phase: "rows",
        index: 0,
        lastKey: null,
        mediaOffset: 0,
      } satisfies BackupCursor,
      rowCounts: { total: 0 },
      fileName,
      meta: { warnings: [], planned, institutionName: label } satisfies BackupMeta,
    },
  });

  const fileKey = archiveKey(job.id, target.institutionId);
  await ensureBackupDir(target.institutionId ?? "platform");

  let institutionName = label;
  if (target.scope === "INSTITUTION" && target.institutionId) {
    const institution = await db.institution.findUnique({
      where: { id: target.institutionId },
      select: { name: true },
    });
    institutionName = institution?.name ?? label;
  }

  const header: BackupHeader = {
    t: "meta",
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    scope: target.scope,
    createdAt: createdAt.toISOString(),
    institution: target.institutionId
      ? { id: target.institutionId, name: institutionName }
      : null,
    categories,
    counts: planned,
    appVersion: packageJson.version ?? "",
  };

  await writeFile(resolveBackupPath(fileKey), serializeLine(header), "utf8");
  await writeFile(
    resolveBackupPath(mediaIndexKey(job.id, target.institutionId)),
    "",
    "utf8",
  );
  await db.dataTransferJob.update({
    where: { id: job.id },
    data: {
      filePath: fileKey,
      meta: {
        warnings: [],
        planned,
        institutionName,
      } satisfies BackupMeta,
    },
  });

  if (actorId) {
    await recordAudit({
      action: "backup.started",
      entityType: "DataTransferJob",
      entityId: job.id,
      institutionId: target.institutionId,
      actorId,
      metadata: { scope: target.scope, categories, planned },
    });
  }

  return { id: job.id, fileName, planned, totalSteps };
}

type ChunkResult = { written: number; lastKey: string | null };

async function writeRowChunk(
  job: DataTransferJob,
  entry: PlannedModel,
  lastKey: string | null,
): Promise<ChunkResult> {
  const spec = MODELS[entry.model];
  const where: Row = scopeWhere(entry.model, entry.category, jobTarget(job));
  if (lastKey) where[spec.orderField] = { gt: lastKey };

  const rows = await modelDelegate(spec).findMany({
    where,
    orderBy: { [spec.orderField]: "asc" },
    take: ROW_CHUNK,
    select: selectFor(spec),
  });

  if (rows.length === 0) return { written: 0, lastKey: null };

  const fileKey = job.filePath as string;
  const lines: string[] = [];
  const mediaKeys: string[] = [];

  for (const row of rows) {
    const value: Row = {};
    for (const field of spec.fields) value[field] = row[field] ?? null;
    if (spec.embed === "questionMedia") {
      value.media = Array.isArray(row.media) ? row.media : [];
    }
    if (spec.embed === "rolePermissions") {
      value.permissions = Array.isArray(row.permissions) ? row.permissions : [];
    }

    lines.push(serializeLine({ t: "row", c: entry.category, m: entry.model, v: value }));
    mediaKeys.push(...mediaKeysForRow(entry.model, value));
  }

  if (entry.model === "membership") {
    const ids = rows
      .map((row) => row.userId)
      .filter((id): id is string => typeof id === "string");

    if (ids.length > 0) {
      const users = await db.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, email: true, phone: true },
      });
      const userLines = users.map((user) =>
        serializeLine({ t: "user", v: user } satisfies UserLine),
      );
      lines.unshift(...userLines);
    }
  }

  await appendLines(fileKey, lines);
  await appendLines(
    mediaIndexKey(job.id, job.institutionId),
    mediaKeys.map((key) => `${key}\n`),
  );

  const last = rows[rows.length - 1][spec.orderField];
  return {
    written: rows.length,
    lastKey: typeof last === "string" ? last : null,
  };
}

/** Collapses the media index to unique keys once the row phase is over. */
async function dedupeMediaIndex(job: DataTransferJob) {
  const indexKey = mediaIndexKey(job.id, job.institutionId);
  const raw = await readFile(resolveBackupPath(indexKey), "utf8");
  const seen = new Set<string>();

  for (const line of raw.split("\n")) {
    const key = line.trim();
    if (key.length > 0) seen.add(key);
  }

  await writeFile(
    resolveBackupPath(indexKey),
    [...seen].map((key) => `${key}\n`).join(""),
    "utf8",
  );

  return seen.size;
}

function mimeFor(key: string) {
  switch (path.extname(key).toLowerCase()) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".svg":
      return "image/svg+xml";
    case ".pdf":
      return "application/pdf";
    default:
      return "application/octet-stream";
  }
}

type MediaChunkResult = {
  read: number;
  mediaBytes: number;
  nextOffset: number;
  done: boolean;
  warnings: string[];
};

async function writeMediaChunk(
  job: DataTransferJob,
  cursor: BackupCursor,
  warnings: string[],
): Promise<MediaChunkResult> {
  const chunk = await readLineChunk(
    mediaIndexKey(job.id, job.institutionId),
    cursor.mediaOffset,
    MEDIA_CHUNK,
  );

  const lines: string[] = [];
  const missing: string[] = [];
  let mediaBytes = 0;

  for (const raw of chunk.lines) {
    const key = raw.trim();
    if (key.length === 0) continue;
    try {
      const bytes = await readFile(path.join(UPLOAD_ROOT, key));
      const line: MediaLine = {
        t: "media",
        key,
        mimeType: mimeFor(key),
        sha256: createHash("sha256").update(bytes).digest("hex"),
        data: bytes.toString("base64"),
      };
      lines.push(serializeLine(line));
      mediaBytes += bytes.length;
    } catch {
      missing.push(key);
    }
  }

  await appendLines(job.filePath as string, lines);

  const nextWarnings = [...warnings];
  if (missing.length > 0) {
    nextWarnings.push(
      `${missing.length} image file${missing.length === 1 ? "" : "s"} could not be read and will be missing after a restore.`,
    );
  }

  return {
    read: chunk.lines.length,
    mediaBytes,
    nextOffset: chunk.nextOffset,
    done: chunk.done,
    warnings: nextWarnings,
  };
}

async function finishBackup(job: DataTransferJob, cursor: BackupCursor) {
  const counts = (job.rowCounts ?? {}) as Record<string, number>;
  const meta = metaOf(job);
  const endLine: EndLine = {
    t: "end",
    rows: counts.total ?? 0,
    mediaBytes: meta.mediaBytes ?? 0,
    counts,
  };
  await appendLines(job.filePath as string, [serializeLine(endLine)]);

  const size = await backupFileSize(job.filePath as string);
  const finished = await db.dataTransferJob.update({
    where: { id: job.id },
    data: {
      status: "SUCCEEDED",
      phase: "done",
      finishedAt: new Date(),
      fileSize: size,
      cursor: { ...cursor, phase: "finish" } satisfies BackupCursor,
    },
  });

  await recordAudit({
    action: "backup.completed",
    entityType: "DataTransferJob",
    entityId: job.id,
    institutionId: job.institutionId,
    actorId: job.actorId,
    metadata: { counts, size },
  });

  await pruneBackups(job);
  return finished;
}

async function removeJobFiles(job: { id: string; institutionId: string | null; filePath: string | null }) {
  if (job.filePath) {
    await removeBackupFile(job.filePath).catch(() => undefined);
  }
  await removeBackupFile(mediaIndexKey(job.id, job.institutionId)).catch(() => undefined);
}

async function pruneBackups(job: DataTransferJob) {
  const keep = job.institutionId ? KEEP_INSTITUTION_BACKUPS : KEEP_PLATFORM_BACKUPS;

  try {
    const stale = await db.dataTransferJob.findMany({
      where: {
        kind: "BACKUP",
        institutionId: job.institutionId,
        scope: job.scope,
        status: "SUCCEEDED",
        id: { not: job.id },
      },
      orderBy: { createdAt: "desc" },
      skip: keep - 1,
      select: { id: true, institutionId: true, filePath: true },
    });

    for (const entry of stale) {
      await db.dataTransferJob.delete({ where: { id: entry.id } });
      await removeJobFiles(entry);
    }
  } catch (error) {
    logger.warn("backup.prune_failed", { jobId: job.id, error: String(error) });
  }
}

/**
 * Runs one unit of a backup and persists the cursor, so the UI polls a real
 * progress bar instead of waiting on one long request.
 */
export async function runBackupStep(jobId: string) {
  const loaded = await db.dataTransferJob.findUnique({ where: { id: jobId } });
  if (!loaded) throw new Error("Backup job not found.");
  if (loaded.kind !== "BACKUP") throw new Error("Not a backup job.");
  if (
    loaded.status === "SUCCEEDED" ||
    loaded.status === "FAILED" ||
    loaded.status === "CANCELLED"
  ) {
    return jobSnapshot(loaded);
  }

  const job =
    loaded.status === "RUNNING"
      ? loaded
      : await db.dataTransferJob.update({
          where: { id: jobId },
          data: { status: "RUNNING" },
        });

  const plan = writePlan(jobTarget(job).scope, jobCategories(job));
  const cursor = cursorOf(job);
  const meta = metaOf(job);
  const counts = (job.rowCounts ?? {}) as Record<string, number>;

  try {
    if (cursor.phase === "rows") {
      let index = cursor.index;
      let lastKey = cursor.lastKey;

      while (index < plan.length) {
        const entry = plan[index];
        const result = await writeRowChunk(job, entry, lastKey);

        if (result.written > 0) {
          counts[entry.category] = (counts[entry.category] ?? 0) + result.written;
          counts.total = (counts.total ?? 0) + result.written;

          if (result.written < ROW_CHUNK) {
            index += 1;
            lastKey = null;
          } else {
            lastKey = result.lastKey;
          }

          const updated = await db.dataTransferJob.update({
            where: { id: job.id },
            data: {
              doneSteps: { increment: 1 },
              rowCounts: counts,
              cursor: {
                phase: "rows",
                index,
                lastKey,
                mediaOffset: 0,
              } satisfies BackupCursor,
            },
          });
          return jobSnapshot(updated);
        }

        index += 1;
        lastKey = null;
      }

      const mediaFiles = await dedupeMediaIndex(job);
      const mediaSteps = Math.ceil(mediaFiles / MEDIA_CHUNK);
      const updated = await db.dataTransferJob.update({
        where: { id: job.id },
        data: {
          phase: "media",
          totalSteps: job.doneSteps + mediaSteps + 1,
          cursor: {
            phase: "media",
            index: 0,
            lastKey: null,
            mediaOffset: 0,
          } satisfies BackupCursor,
          meta: { ...meta, mediaFiles } satisfies BackupMeta,
        },
      });
      return jobSnapshot(updated);
    }

    if (cursor.phase === "media") {
      const result = await writeMediaChunk(job, cursor, meta.warnings);
      const nextCursor: BackupCursor = {
        phase: result.done ? "finish" : "media",
        index: 0,
        lastKey: null,
        mediaOffset: result.nextOffset,
      };

      const updated = await db.dataTransferJob.update({
        where: { id: job.id },
        data: {
          doneSteps: result.read > 0 ? { increment: 1 } : undefined,
          phase: result.done ? "finish" : "media",
          cursor: nextCursor,
          meta: {
            ...meta,
            warnings: result.warnings,
            mediaBytes: (meta.mediaBytes ?? 0) + result.mediaBytes,
          } satisfies BackupMeta,
        },
      });
      return jobSnapshot(updated);
    }

    const finished = await finishBackup(job, cursor);
    return jobSnapshot(finished);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The backup failed.";
    logger.error("backup.step_failed", error, { jobId: job.id, phase: cursor.phase });
    const failed = await db.dataTransferJob.update({
      where: { id: job.id },
      data: { status: "FAILED", error: message, finishedAt: new Date() },
    });
    return jobSnapshot(failed);
  }
}

export async function deleteBackupJob(jobId: string) {
  const job = await db.dataTransferJob.findUnique({ where: { id: jobId } });
  if (!job) return;
  await db.dataTransferJob.delete({ where: { id: jobId } });
  await removeJobFiles(job);
}
