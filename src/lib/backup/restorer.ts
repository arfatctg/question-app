import { createHash, randomBytes, randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { createWriteStream, type WriteStream } from "node:fs";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";

import type { DataTransferJob } from "@prisma/client";

import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";

import {
  categorySpec,
  deletePlan,
  expandSelection,
  MODELS,
  refScopeWhere,
  scopeWhere,
  sortCategories,
  writePlan,
} from "./categories";
import {
  isSafeMediaKey,
  MAX_LINE_BYTES,
  parseHeader,
  parseLine,
  type ParseResult,
} from "./format";
import {
  backupFileSize,
  ensureBackupDir,
  readLineChunk,
  removeBackupDir,
  resolveBackupPath,
} from "./reader";
import {
  jobCategories,
  jobSnapshot,
  jobTarget,
  runBackupStep,
  startBackupJob,
  type JobSnapshot,
} from "./exporter";
import type {
  BackupCategoryKey,
  BackupHeader,
  BackupModelKey,
  Row,
  TransferTarget,
  TransferScope,
  UserRecord,
} from "./types";

const UPLOAD_ROOT = path.join(process.cwd(), "public", "uploads");

/** Media lands in a web-served folder, so only real images are accepted. */
const IMAGE_EXTENSIONS: Record<string, readonly string[]> = {
  "image/png": [".png"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/webp": [".webp"],
  "image/gif": [".gif"],
};

function matchesImageSignature(mimeType: string, bytes: Uint8Array) {
  const startsWith = (signature: readonly number[]) =>
    signature.every((value, index) => bytes[index] === value);
  switch (mimeType) {
    case "image/png":
      return startsWith([0x89, 0x50, 0x4e, 0x47]);
    case "image/jpeg":
      return startsWith([0xff, 0xd8, 0xff]);
    case "image/gif":
      return startsWith([0x47, 0x49, 0x46, 0x38]);
    case "image/webp":
      return (
        startsWith([0x52, 0x49, 0x46, 0x46]) &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    default:
      return false;
  }
}

const WRITE_CHUNK = 200;
const MEDIA_CHUNK = 10;
const MAX_BACKUP_BYTES = 2 * 1024 * 1024 * 1024;
/** A safety backup that would take longer than this is reported and skipped. */
const SAFETY_STEP_CAP = 240;

type Delegate = {
  findMany(args?: unknown): Promise<Row[]>;
  upsert(args: unknown): Promise<Row>;
  createMany(args: unknown): Promise<{ count: number }>;
  updateMany(args?: unknown): Promise<{ count: number }>;
  deleteMany(args?: unknown): Promise<{ count: number }>;
};

function delegateOn(client: unknown, specName: string): Delegate {
  const found = (client as Record<string, Delegate | undefined>)[specName];
  if (!found) throw new Error(`Unknown Prisma delegate: ${specName}`);
  return found;
}

function delegateFor(model: BackupModelKey) {
  return delegateOn(db, MODELS[model].delegate);
}

export type RestoreManifest = {
  createdAt: string;
  scope: TransferScope;
  institution: { id: string; name: string } | null;
  categories: BackupCategoryKey[];
  counts: Record<string, number>;
  /** `${category}__${model}` → line count, matching the split files. */
  entries: Record<string, number>;
  users: number;
  mediaFiles: number;
  mediaBytes: number;
  sizeBytes: number;
  warnings: string[];
};

export type RestoreCursor = {
  phase: "prepare" | "delete" | "media" | "write" | "finish";
  index: number;
  offset: number;
  mediaOffset: number;
};

export type RestoreMeta = {
  manifest?: RestoreManifest;
  safetyJobId?: string;
  warnings: string[];
  written?: Record<string, number>;
  skipped?: number;
  acknowledged?: boolean;
};

function metaOf(job: DataTransferJob): RestoreMeta {
  const raw = (job.meta ?? {}) as Partial<RestoreMeta>;
  return { ...raw, warnings: Array.isArray(raw.warnings) ? raw.warnings : [] };
}

function cursorOf(job: DataTransferJob): RestoreCursor {
  const raw = (job.cursor ?? {}) as Partial<RestoreCursor>;
  const phases = ["prepare", "delete", "media", "write", "finish"] as const;
  const phase = phases.find((value) => value === raw.phase) ?? "prepare";
  return {
    phase,
    index: typeof raw.index === "number" ? raw.index : 0,
    offset: typeof raw.offset === "number" ? raw.offset : 0,
    mediaOffset: typeof raw.mediaOffset === "number" ? raw.mediaOffset : 0,
  };
}

export function restoreSnapshot(job: DataTransferJob): JobSnapshot {
  return {
    ...jobSnapshot(job),
    downloadReady: false,
  };
}

function restoreRoot(jobId: string) {
  return `uploads/${jobId}`;
}

function splitKey(jobId: string, category: BackupCategoryKey, model: BackupModelKey) {
  return `${restoreRoot(jobId)}/${category}__${model}.jsonl`;
}

function usersKey(jobId: string) {
  return `${restoreRoot(jobId)}/users.jsonl`;
}

function mediaKey(jobId: string) {
  return `${restoreRoot(jobId)}/media.jsonl`;
}

function manifestKey(jobId: string) {
  return `${restoreRoot(jobId)}/manifest.json`;
}

/** Class rows land before their owner is guaranteed to exist, so the alias
 *  self-reference is applied once every class in the restore is written. */
function classAliasKey(jobId: string) {
  return `${restoreRoot(jobId)}/class-aliases.jsonl`;
}

function userMapKey(jobId: string) {
  return `${restoreRoot(jobId)}/users.map.json`;
}

function roleMapKey(jobId: string) {
  return `${restoreRoot(jobId)}/roles.map.json`;
}

export function newRestoreId() {
  return randomUUID();
}

async function writeLine(stream: WriteStream, line: string) {
  if (!stream.write(line)) await once(stream, "drain");
}

async function closeStream(stream: WriteStream) {
  await new Promise<void>((resolve, reject) => {
    stream.once("error", reject);
    stream.end(() => resolve());
  });
}

export type IngestResult =
  | { ok: true; manifest: RestoreManifest }
  | { ok: false; error: string };

/**
 * Streams the uploaded archive through the parser and splits it into one file
 * per category/model, so every later restore step reads a small, seekable file.
 */
export async function ingestBackup(input: {
  jobId: string;
  scope: TransferScope;
  institutionId: string | null;
  body: ReadableStream<Uint8Array>;
}): Promise<IngestResult> {
  const { jobId, scope, institutionId, body } = input;
  const root = restoreRoot(jobId);

  await ensureBackupDir(root);

  const streams = new Map<string, WriteStream>();
  const decoder = new StringDecoder("utf8");

  const headerRef: { value: BackupHeader | null } = { value: null };
  let ended = false;
  let pending = "";
  let size = 0;
  let users = 0;
  let mediaFiles = 0;
  let mediaBytes = 0;
  const counts: Record<string, number> = {};
  const entries: Record<string, number> = {};
  const warnings: string[] = [];

  const streamFor = (name: string) => {
    const existing = streams.get(name);
    if (existing) return existing;
    const created = createWriteStream(resolveBackupPath(`${root}/${name}`), {
      flags: "w",
    });
    streams.set(name, created);
    return created;
  };

  const handleLine = async (text: string): Promise<string | null> => {
    if (text.trim().length === 0) return null;

    if (!headerRef.value) {
      const parsed = parseHeader(text);
      if (!parsed.ok) return parsed.error;
      if (parsed.header.scope !== scope) {
        return scope === "PLATFORM"
          ? "This is an institute backup. Restore it from the institute's own Backup page."
          : "This is a platform backup and can only be restored by a platform admin.";
      }
      if (scope === "INSTITUTION" && parsed.header.institution?.id !== institutionId) {
        return "That backup belongs to a different institute and cannot be restored here.";
      }
      const foreign = parsed.header.categories.find(
        (key) => categorySpec(key).scope !== scope,
      );
      if (foreign) {
        return `The backup contains platform content (${foreign}), which an institute cannot restore.`;
      }
      headerRef.value = parsed.header;
      return null;
    }

    const parsed: ParseResult = parseLine(text);
    if (!parsed.ok) return parsed.error;

    switch (parsed.line.type) {
      case "meta":
        return "The backup contains more than one header.";
      case "end":
        ended = true;
        return null;
      case "user":
        await writeLine(streamFor("users.jsonl"), `${text}\n`);
        users += 1;
        return null;
      case "media":
        await writeLine(streamFor("media.jsonl"), `${text}\n`);
        mediaFiles += 1;
        mediaBytes += Math.ceil((parsed.line.value.data.length * 3) / 4);
        return null;
      case "row": {
        const { category, model } = parsed.line;
        if (!headerRef.value?.categories.includes(category)) {
          return `The backup has ${category} rows it did not declare in its header.`;
        }
        if (!categorySpec(category).models.includes(model)) {
          return `The backup puts a ${model} row under ${category}, which is not allowed.`;
        }
        const id = `${category}__${model}`;
        await writeLine(streamFor(`${id}.jsonl`), `${text}\n`);
        counts[category] = (counts[category] ?? 0) + 1;
        entries[id] = (entries[id] ?? 0) + 1;
        return null;
      }
      default:
        return "The backup contains a record this app does not understand.";
    }
  };

  try {
    for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BACKUP_BYTES) {
        throw new Error("The backup file is larger than 2 GB.");
      }

      pending += decoder.write(Buffer.from(chunk));

      let from = 0;
      for (;;) {
        const newline = pending.indexOf("\n", from);
        if (newline === -1) break;
        const line = pending.slice(from, newline);
        from = newline + 1;
        const problem = await handleLine(line);
        if (problem) throw new Error(problem);
      }

      pending = pending.slice(from);
      if (pending.length > MAX_LINE_BYTES) {
        throw new Error("A line in the backup file is too large.");
      }
    }

    pending += decoder.end();
    if (pending.trim().length > 0) {
      const problem = await handleLine(pending);
      if (problem) throw new Error(problem);
    }

    const header = headerRef.value;
    if (!header) throw new Error("That file is not a Question App backup.");
    if (!ended) {
      throw new Error(
        "The backup file is incomplete — its last line is missing. Download it again.",
      );
    }

    for (const stream of streams.values()) await closeStream(stream);
    streams.clear();

    const document: RestoreManifest = {
      createdAt: header.createdAt,
      scope: header.scope,
      institution: header.institution,
      categories: header.categories,
      counts,
      entries,
      users,
      mediaFiles,
      mediaBytes,
      sizeBytes: size,
      warnings,
    };

    await writeFile(
      resolveBackupPath(manifestKey(jobId)),
      JSON.stringify(document),
      "utf8",
    );

    for (const category of header.categories) {
      if ((counts[category] ?? 0) === 0) {
        warnings.push(`The backup contains no ${categorySpec(category).label}.`);
      }
    }

    return { ok: true, manifest: document };
  } catch (error) {
    for (const stream of streams.values()) {
      await closeStream(stream).catch(() => undefined);
    }
    streams.clear();
    await removeBackupDir(root).catch(() => undefined);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "The backup could not be read.",
    };
  }
}

export async function readManifest(jobId: string): Promise<RestoreManifest> {
  const raw = await readFile(resolveBackupPath(manifestKey(jobId)), "utf8");
  return JSON.parse(raw) as RestoreManifest;
}

/* ------------------------------------------------------------------ */
/* Preflight                                                          */
/* ------------------------------------------------------------------ */

export type Preflight = {
  blockers: string[];
  warnings: string[];
};

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

export async function preflightRestore(
  target: TransferTarget,
  categories: readonly BackupCategoryKey[],
): Promise<Preflight> {
  const selected = new Set(expandSelection(target.scope, categories));
  const blockers: string[] = [];
  const warnings: string[] = [];
  const institutionId = target.institutionId;

  if (target.scope === "INSTITUTION" && !institutionId) {
    return { blockers: ["No institute is selected."], warnings };
  }

  if (selected.has("questions") && !selected.has("papers")) {
    const items = await db.paperItem.count({
      where: { paper: { institutionId: institutionId as string } },
    });
    if (items > 0) {
      blockers.push(
        `${plural(items, "paper item")} still use these questions. Include Question papers in the restore, or delete those papers first.`,
      );
    }
  }

  if (selected.has("exams") && !selected.has("papers")) {
    const papers = await db.paper.count({
      where: {
        institutionId: institutionId as string,
        OR: [{ examId: { not: null } }, { slotId: { not: null } }],
      },
    });
    if (papers > 0) {
      blockers.push(
        `${plural(papers, "question paper")} still belong to these exams. Include Question papers in the restore, or remove those papers first.`,
      );
    }
  }

  if (selected.has("staff")) {
    warnings.push(
      "Team accounts are matched by email. Existing accounts keep their password; new ones must use “forgot password”.",
    );
  }

  if (selected.has("bookReports")) {
    warnings.push("Book reports whose page is not on this server are skipped.");
  }

  if (target.scope === "PLATFORM") {
    if (selected.has("taxonomy")) {
      if (!selected.has("globalQuestions")) {
        const count = await db.question.count({ where: { institutionId: null } });
        if (count > 0) {
          blockers.push(
            `${plural(count, "global question")} use this taxonomy. Include Global question bank in the restore.`,
          );
        }
      }

      if (!selected.has("institutions")) {
        const [questions, papers, slots] = await Promise.all([
          db.question.count({ where: { institutionId: { not: null } } }),
          db.paper.count({}),
          db.examSlot.count({}),
        ]);
        if (questions + papers + slots > 0) {
          blockers.push(
            `${plural(questions + papers + slots, "institute row")} use this taxonomy. Include Institutions in the restore, or restore only the taxonomy on an empty server.`,
          );
        }
      }

      if (!selected.has("books")) {
        const books = await db.book.count({});
        if (books > 0) {
          blockers.push(
            `${plural(books, "book")} belong to this taxonomy and would be deleted. Include Books in the restore.`,
          );
        }
      }
    }

    if (selected.has("books")) {
      const reports = await db.bookPageReport.count({});
      if (reports > 0) {
        warnings.push(
          `${plural(reports, "book report")} will be deleted with the pages they point at.`,
        );
      }
    }

    if (selected.has("institutions")) {
      const count = await db.institution.count({});
      warnings.push(
        `This replaces the content of ${plural(count, "institute")}. Anything not in the backup is deleted.`,
      );
    }
  }

  return { blockers, warnings };
}

/* ------------------------------------------------------------------ */
/* Start                                                              */
/* ------------------------------------------------------------------ */

export type StartRestoreInput = {
  jobId: string;
  categories: BackupCategoryKey[];
  actorId: string | null;
};

export type StartRestoreResult =
  | { ok: true; id: string }
  | { ok: false; error: string; blockers?: string[]; warnings?: string[] };

function isTerminal(status: DataTransferJob["status"]) {
  return status === "SUCCEEDED" || status === "FAILED" || status === "CANCELLED";
}

async function safetyBackup(
  target: TransferTarget,
  categories: BackupCategoryKey[],
  actorId: string | null,
  label: string,
) {
  const created = await startBackupJob({ target, categories, actorId, label });
  let snapshot = await runBackupStep(created.id);
  let steps = 0;

  while (!isTerminal(snapshot.status) && steps < SAFETY_STEP_CAP) {
    snapshot = await runBackupStep(created.id);
    steps += 1;
  }

  return { id: created.id, status: snapshot.status };
}

export async function startRestoreJob(
  input: StartRestoreInput,
): Promise<StartRestoreResult> {
  const job = await db.dataTransferJob.findUnique({ where: { id: input.jobId } });
  if (!job || job.kind !== "RESTORE") {
    return { ok: false, error: "Restore job not found." };
  }
  if (job.status === "RUNNING" || job.status === "SUCCEEDED") {
    return { ok: false, error: "That restore has already started." };
  }

  const manifest = metaOf(job).manifest;
  if (!manifest) return { ok: false, error: "This restore has no uploaded file." };

  const target = jobTarget(job);

  if (manifest.scope !== target.scope) {
    return { ok: false, error: "The backup does not match this page's scope." };
  }
  if (
    target.scope === "INSTITUTION" &&
    manifest.institution?.id !== target.institutionId
  ) {
    return {
      ok: false,
      error: "That backup belongs to a different institute and cannot be restored here.",
    };
  }

  const running = await db.dataTransferJob.findFirst({
    where: {
      kind: "RESTORE",
      status: "RUNNING",
      id: { not: job.id },
      institutionId: target.institutionId,
    },
    select: { id: true },
  });
  if (running) {
    return {
      ok: false,
      error: "Another restore is already running here. Wait for it to finish before starting this one.",
    };
  }

  const available = new Set(manifest.categories);
  const unknown = input.categories.find((key) => !available.has(key));
  if (unknown) {
    return {
      ok: false,
      error: `The backup does not contain ${categorySpec(unknown).label}.`,
    };
  }

  const selection = sortCategories(
    expandSelection(target.scope, input.categories).filter((key) =>
      available.has(key),
    ),
  );
  if (selection.length === 0) {
    return { ok: false, error: "Choose at least one category to restore." };
  }

  const preflight = await preflightRestore(target, selection);
  if (preflight.blockers.length > 0) {
    return {
      ok: false,
      error: preflight.blockers[0],
      blockers: preflight.blockers,
      warnings: preflight.warnings,
    };
  }

  const label = manifest.institution?.name ?? "Platform";
  const safety = await safetyBackup(
    target,
    selection,
    input.actorId,
    `${label} — before restore`,
  ).catch((error) => {
    logger.warn("restore.safety_backup_failed", {
      jobId: job.id,
      error: String(error),
    });
    return null;
  });

  const warnings = [...preflight.warnings];
  if (!safety || safety.status !== "SUCCEEDED") {
    warnings.push(
      "A safety copy could not be taken before this restore. Continue only if you have another copy of your data.",
    );
  }

  const deleteModels = deletePlan(target.scope, selection).filter(
    (entry) => !MODELS[entry.model].neverDelete && entry.model !== "institution",
  ).length;

  const writeModels = writePlan(target.scope, selection);
  const writeChunks = writeModels.reduce((total, entry) => {
    const count = manifest.entries[`${entry.category}__${entry.model}`] ?? 0;
    return total + Math.ceil(count / WRITE_CHUNK);
  }, 0);
  const mediaChunks = Math.ceil(manifest.mediaFiles / MEDIA_CHUNK);

  await db.dataTransferJob.update({
    where: { id: job.id },
    data: {
      status: "QUEUED",
      categories: selection,
      phase: "prepare",
      doneSteps: 0,
      totalSteps: 1 + deleteModels + mediaChunks + writeChunks + 1,
      rowCounts: manifest.counts,
      error: null,
      finishedAt: null,
      cursor: {
        phase: "prepare",
        index: 0,
        offset: 0,
        mediaOffset: 0,
      } satisfies RestoreCursor,
      meta: {
        ...metaOf(job),
        manifest,
        safetyJobId: safety?.id,
        warnings,
        written: {},
        skipped: 0,
        acknowledged: true,
      } satisfies RestoreMeta,
    },
  });

  if (input.actorId) {
    await recordAudit({
      action: "restore.started",
      entityType: "DataTransferJob",
      entityId: job.id,
      institutionId: target.institutionId,
      actorId: input.actorId,
      metadata: {
        scope: target.scope,
        categories: selection,
        safetyJobId: safety?.id,
      },
    });
  }

  return { ok: true, id: job.id };
}

/* ------------------------------------------------------------------ */
/* Steps                                                              */
/* ------------------------------------------------------------------ */

type Maps = {
  users: Record<string, string>;
  roles: Record<string, string>;
};

async function buildMaps(job: DataTransferJob): Promise<{
  users: Record<string, string>;
  roles: Record<string, string>;
  created: number;
}> {
  const users: Record<string, string> = {};
  let created = 0;

  const hasUsers = (await backupFileSize(usersKey(job.id))) !== null;
  let offset = 0;
  while (hasUsers) {
    const chunk = await readLineChunk(usersKey(job.id), offset, 200);
    offset = chunk.nextOffset;

    for (const raw of chunk.lines) {
      const parsed = parseLine(raw);
      if (!parsed.ok || parsed.line.type !== "user") continue;
      const user = parsed.line.value as UserRecord;
      const email = user.email.trim().toLowerCase();
      if (email.length === 0) continue;

      const existing = await db.user.findUnique({
        where: { email },
        select: { id: true },
      });

      if (existing) {
        users[user.id] = existing.id;
        continue;
      }

      const account = await db.user.create({
        data: { name: user.name || email, email, phone: user.phone },
        select: { id: true },
      });
      users[user.id] = account.id;
      created += 1;
    }

    if (chunk.done) break;
  }

  const roles: Record<string, string> = {};
  const systemRoles = await db.role.findMany({
    where: { isSystem: true },
    select: { id: true, key: true, institutionId: true },
  });
  const byKey = new Map(
    systemRoles.map((role) => [`${role.institutionId ?? ""}|${role.key}`, role.id]),
  );

  const roleFiles = await Promise.all(
    jobCategories(job).map(async (category) => {
      if (!categorySpec(category).models.includes("role")) return [] as string[];
      const key = splitKey(job.id, category, "role");
      if ((await backupFileSize(key)) === null) return [] as string[];
      const lines: string[] = [];
      let readOffset = 0;
      for (;;) {
        const chunk = await readLineChunk(key, readOffset, 200);
        readOffset = chunk.nextOffset;
        lines.push(...chunk.lines);
        if (chunk.done) break;
      }
      return lines;
    }),
  );

  for (const lines of roleFiles) {
    for (const raw of lines) {
      const parsed = parseLine(raw);
      if (!parsed.ok || parsed.line.type !== "row") continue;
      const value = parsed.line.value;
      const key = `${String(value.institutionId ?? "")}|${String(value.key ?? "")}`;
      const survivor = byKey.get(key);
      if (survivor && survivor !== value.id) roles[String(value.id)] = survivor;
    }
  }

  return { users, roles, created };
}

async function loadMaps(job: DataTransferJob): Promise<Maps> {
  const read = async (key: string) => {
    try {
      return JSON.parse(await readFile(resolveBackupPath(key), "utf8")) as Record<
        string,
        string
      >;
    } catch {
      return {};
    }
  };

  return {
    users: await read(userMapKey(job.id)),
    roles: await read(roleMapKey(job.id)),
  };
}

type WriteContext = {
  job: DataTransferJob;
  target: TransferTarget;
  manifest: RestoreManifest;
  maps: Maps;
  actorUserId: string | null;
  institutions: Set<string> | null;
};

function fieldValue(spec: (typeof MODELS)[BackupModelKey], row: Row) {
  const value: Row = {};
  for (const field of spec.fields) value[field] = row[field] ?? null;
  return value;
}

function remapRefsValue(
  value: Row,
  refs: readonly { field: string; model: BackupModelKey }[],
): string[] {
  const ids: string[] = [];
  for (const ref of refs) {
    const raw = value[ref.field];
    if (typeof raw === "string" && raw.length > 0) ids.push(raw);
  }
  return ids;
}

/** Every id any of these rows points at through the given references. */
function refIds(
  values: readonly Row[],
  refs: readonly { field: string; model: BackupModelKey }[],
): string[] {
  const ids = new Set<string>();
  for (const value of values) {
    for (const id of remapRefsValue(value, refs)) ids.add(id);
  }
  return [...ids];
}

async function existingIds(
  model: BackupModelKey,
  ids: readonly string[],
  scope: Row = {},
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await delegateFor(model).findMany({
    where: { AND: [scope, { id: { in: [...new Set(ids)] } }] },
    select: { id: true },
  });
  return new Set(rows.map((row) => String(row.id)));
}

/**
 * Ids already taken by a row this restore does not own. Upserting one of those
 * would rewrite another tenant's row (or a global one) with the file's values,
 * so they are skipped instead.
 */
async function foreignIds(
  model: BackupModelKey,
  category: BackupCategoryKey,
  ids: readonly string[],
  target: TransferTarget,
): Promise<Set<string>> {
  const taken = await existingIds(model, ids);
  if (taken.size === 0) return taken;
  const owned = await existingIds(
    model,
    [...taken],
    scopeWhere(model, category, target),
  );
  for (const id of owned) taken.delete(id);
  return taken;
}

async function prepareValue(
  context: WriteContext,
  category: BackupCategoryKey,
  model: BackupModelKey,
  raw: Row,
): Promise<Row | null> {
  const spec = MODELS[model];
  const value = fieldValue(spec, raw);

  if (spec.hasInstitution) {
    if (categorySpec(category).entity === "global") {
      value.institutionId = null;
    } else if (context.target.scope === "INSTITUTION") {
      value.institutionId = context.target.institutionId;
    } else if (context.institutions) {
      const id = typeof value.institutionId === "string" ? value.institutionId : "";
      if (!context.institutions.has(id)) return null;
    }
  }

  for (const field of spec.userFields ?? []) {
    const original = typeof value[field] === "string" ? (value[field] as string) : null;
    const mapped = original ? context.maps.users[original] : undefined;
    if (field === "userId" && original && !mapped) return null;
    value[field] = mapped ?? null;
  }

  if (model === "membership") {
    const roleId = value.roleId;
    if (typeof roleId === "string") {
      value.roleId = context.maps.roles[roleId] ?? roleId;
    }
    if (
      context.actorUserId &&
      context.target.scope === "INSTITUTION" &&
      value.userId === context.actorUserId &&
      value.institutionId === context.target.institutionId
    ) {
      return null;
    }
  }

  if (model === "role") {
    if (context.target.scope === "INSTITUTION") {
      value.isSystem = false;
      value.scope = "INSTITUTION";
    }
    const original = String(value.id);
    const mapped = context.maps.roles[original];
    if (mapped && mapped !== original) return null;
  }

  return value;
}

function embeddedChildren(
  spec: (typeof MODELS)[BackupModelKey],
  parentId: string,
  raw: Row,
): Record<string, unknown>[] {
  if (spec.embed === "questionMedia") {
    const list = Array.isArray(raw.media) ? (raw.media as Row[]) : [];
    return list
      .filter((item) => typeof item.mediaId === "string")
      .map((item) => ({
        questionId: parentId,
        mediaId: item.mediaId,
        role: typeof item.role === "string" ? item.role : "STEM",
        order: typeof item.order === "number" ? item.order : 0,
      }));
  }

  if (spec.embed === "rolePermissions") {
    const list = Array.isArray(raw.permissions) ? (raw.permissions as Row[]) : [];
    return list
      .filter((item) => typeof item.permissionId === "string")
      .map((item) => ({
        roleId: parentId,
        permissionId: item.permissionId,
        scope: typeof item.scope === "string" ? item.scope : "OWN",
      }));
  }

  return [];
}

async function writeChunk(
  context: WriteContext,
  category: BackupCategoryKey,
  model: BackupModelKey,
  offset: number,
): Promise<{ rows: number; offset: number; done: boolean; skipped: number }> {
  const { job } = context;
  const spec = MODELS[model];
  const chunk = await readLineChunk(
    splitKey(job.id, category, model),
    offset,
    WRITE_CHUNK,
  );

  let entries: { value: Row; raw: Row }[] = [];
  let skipped = 0;

  for (const line of chunk.lines) {
    const parsed = parseLine(line);
    if (!parsed.ok || parsed.line.type !== "row") {
      skipped += 1;
      continue;
    }
    const prepared = await prepareValue(context, category, model, parsed.line.value);
    if (!prepared) {
      skipped += 1;
      continue;
    }
    entries.push({ value: prepared, raw: parsed.line.value });
  }

  // A book report whose page is not on this server has nothing to attach to.
  if (model === "bookPageReport" && entries.length > 0) {
    const present = await existingIds(
      "bookPage",
      entries.map((entry) => String(entry.value.pageId)),
    );
    const kept = entries.filter((entry) => present.has(String(entry.value.pageId)));
    skipped += entries.length - kept.length;
    entries = kept;
  }

  let values = entries.map((entry) => entry.value);

  if (values.length > 0) {
    const ids = values
      .map((value) => value.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    if (ids.length > 0) {
      const foreign = await foreignIds(model, category, ids, context.target);
      if (foreign.size > 0) {
        logger.warn("restore.foreign_ids", {
          jobId: job.id,
          model,
          count: foreign.size,
        });
        const kept = entries.filter(
          (entry) => !foreign.has(String(entry.value.id)),
        );
        skipped += entries.length - kept.length;
        entries = kept;
        values = entries.map((entry) => entry.value);
      }
    }
  }

  if (values.length > 0) {
    for (const ref of spec.requiredRefs ?? []) {
      const ids = refIds(values, [ref]);
      const present = await existingIds(
        ref.model,
        ids,
        refScopeWhere(ref.model, category, context.target),
      );
      const gone = ids.filter((id) => !present.has(id));
      if (gone.length > 0) {
        throw new Error(
          `The backup refers to ${plural(gone.length, `row of ${spec.model}`)} whose ${ref.model} is not on this server. Include ${categorySpec(category).label} in the restore together with its ${ref.model}.`,
        );
      }
    }

    for (const ref of spec.optionalRefs ?? []) {
      const ids = refIds(values, [ref]);
      if (ids.length === 0) continue;
      const present = await existingIds(
        ref.model,
        ids,
        refScopeWhere(ref.model, category, context.target),
      );
      for (const value of values) {
        const raw = value[ref.field];
        if (typeof raw === "string" && raw.length > 0 && !present.has(raw)) {
          value[ref.field] = null;
        }
      }
    }

    if (model === "invitation") {
      await refreshInvitationTokens(values);
    }

    const classAliases: { id: string; curriculumClassId: string }[] = [];
    if (model === "class") {
      // The self-reference may point at a class later in the file, so insert
      // every class without it and apply the links once the write phase ends.
      for (const value of values) {
        const ownerId = value.curriculumClassId;
        if (typeof ownerId === "string" && ownerId.length > 0) {
          classAliases.push({ id: String(value.id), curriculumClassId: ownerId });
        }
        value.curriculumClassId = null;
      }
    }

    await db.$transaction(
      async (tx) => {
        const target = delegateOn(tx, spec.delegate);

        if (model === "institution") {
          const scope = scopeWhere(model, category, context.target);
          for (const value of values) {
            const data = { ...value };
            for (const key of spec.pk) delete data[key];
            const result = await target.updateMany({
              where: { AND: [scope, { id: value.id }] },
              data,
            });
            if (result.count === 0) skipped += 1;
          }
          return;
        }

        if (model === "plan") {
          for (const value of values) {
            const data = { ...value };
            for (const key of spec.pk) delete data[key];
            await target.upsert({
              where: { code: value.code },
              create: value,
              update: data,
            });
          }
          return;
        }

        if (model === "platformSetting") {
          for (const value of values) {
            await target.upsert({
              where: { key: value.key },
              create: value,
              update: { value: value.value },
            });
          }
          return;
        }

        if (spec.embed) {
          const childName =
            spec.embed === "questionMedia" ? "questionMedia" : "rolePermission";
          const childForeignKey =
            spec.embed === "questionMedia" ? "questionId" : "roleId";
          const child = delegateOn(tx, childName);

          for (const entry of entries) {
            const value = entry.value;
            const data = { ...value };
            for (const key of spec.pk) delete data[key];
            await target.upsert({
              where: { id: value.id },
              create: value,
              update: data,
            });

            const children = await usableChildren(
              context,
              category,
              spec,
              value.id as string,
              entry.raw,
            );
            await child.deleteMany({
              where: { [childForeignKey]: value.id },
            });
            if (children.length > 0) {
              await child.createMany({ data: children });
            }
          }
          return;
        }

        for (const value of values) {
          const data = { ...value };
          for (const key of spec.pk) delete data[key];
          await target.upsert({
            where: { id: value.id },
            create: value,
            update: data,
          });
        }
      },
      { timeout: 60_000, maxWait: 10_000 },
    );

    if (classAliases.length > 0) {
      await appendFile(
        resolveBackupPath(classAliasKey(job.id)),
        classAliases.map((row) => `${JSON.stringify(row)}\n`).join(""),
        "utf8",
      );
    }
  }

  return {
    rows: values.length,
    offset: chunk.nextOffset,
    done: chunk.done,
    skipped,
  };
}

/** Drops embedded links whose other side is not on this server. */
async function usableChildren(
  context: WriteContext,
  category: BackupCategoryKey,
  spec: (typeof MODELS)[BackupModelKey],
  parentId: string,
  raw: Row,
): Promise<Record<string, unknown>[]> {
  const children = embeddedChildren(spec, parentId, raw);
  if (children.length === 0) return [];

  if (spec.embed === "questionMedia") {
    const present = await existingIds(
      "media",
      children.map((row) => String(row.mediaId)),
      scopeWhere("media", category, context.target),
    );
    return children.filter((row) => present.has(String(row.mediaId)));
  }

  const rows = await db.permission.findMany({
    where: { id: { in: children.map((row) => String(row.permissionId)) } },
    select: { id: true },
  });
  const present = new Set(rows.map((row) => row.id));
  return children.filter((row) => present.has(String(row.permissionId)));
}

/** Tokens are unique across the whole platform; a clash gets a fresh token. */
async function refreshInvitationTokens(values: Row[]) {
  const tokens = values
    .map((value) => (typeof value.token === "string" ? value.token : null))
    .filter((token): token is string => token !== null);

  if (tokens.length === 0) return;

  const clashes = await db.invitation.findMany({
    where: { token: { in: tokens } },
    select: { id: true, token: true },
  });
  const incoming = new Set(
    values.map((value) => (typeof value.id === "string" ? value.id : "")),
  );
  const taken = new Set(
    clashes.filter((row) => !incoming.has(row.id)).map((row) => row.token),
  );

  for (const value of values) {
    if (typeof value.token === "string" && taken.has(value.token)) {
      value.token = randomBytes(24).toString("hex");
    }
  }
}

async function deleteChunk(
  job: DataTransferJob,
  target: TransferTarget,
  categories: BackupCategoryKey[],
  index: number,
): Promise<{ next: number; done: boolean; removed: number }> {
  const plan = deletePlan(target.scope, categories);

  let cursor = index;
  while (cursor < plan.length) {
    const entry = plan[cursor];
    const spec = MODELS[entry.model];
    cursor += 1;

    if (spec.neverDelete || entry.model === "institution") continue;

    const where = { ...scopeWhere(entry.model, entry.category, target) } as Row;

    if (entry.model === "role") {
      where.isSystem = false;
      const actorRole = job.actorId
        ? await db.membership.findFirst({
            where: { userId: job.actorId, institutionId: job.institutionId ?? undefined },
            select: { roleId: true },
          })
        : null;
      if (actorRole?.roleId) where.id = { not: actorRole.roleId };
    }

    if (entry.model === "membership" && job.actorId) {
      where.userId = { not: job.actorId };
    }

    const result = await delegateFor(entry.model).deleteMany({ where });
    return { next: cursor, done: cursor >= plan.length, removed: result.count };
  }

  return { next: cursor, done: true, removed: 0 };
}

async function writeMediaChunk(
  job: DataTransferJob,
  cursor: RestoreCursor,
): Promise<{ read: number; written: number; nextOffset: number; done: boolean }> {
  if ((await backupFileSize(mediaKey(job.id))) === null) {
    return { read: 0, written: 0, nextOffset: 0, done: true };
  }

  const chunk = await readLineChunk(mediaKey(job.id), cursor.mediaOffset, MEDIA_CHUNK);
  let written = 0;

  for (const raw of chunk.lines) {
    const parsed = parseLine(raw);
    if (!parsed.ok || parsed.line.type !== "media") continue;
    const line = parsed.line.value;
    if (!isSafeMediaKey(line.key)) continue;
    if (job.scope === "INSTITUTION" && line.key.startsWith("books/")) continue;

    const allowed = IMAGE_EXTENSIONS[line.mimeType];
    if (!allowed || !allowed.includes(path.extname(line.key).toLowerCase())) {
      logger.warn("restore.media_type", {
        jobId: job.id,
        key: line.key,
        mimeType: line.mimeType,
      });
      continue;
    }

    const bytes = Buffer.from(line.data, "base64");
    if (!matchesImageSignature(line.mimeType, bytes)) {
      logger.warn("restore.media_signature", { jobId: job.id, key: line.key });
      continue;
    }

    const checksum = createHash("sha256").update(bytes).digest("hex");
    if (checksum !== line.sha256) {
      logger.warn("restore.media_checksum", { jobId: job.id, key: line.key });
      continue;
    }

    const target = path.join(UPLOAD_ROOT, line.key);
    const existing = await readFile(target).catch(() => null);
    if (existing) {
      const same = createHash("sha256").update(existing).digest("hex") === checksum;
      if (!same) {
        // Never replace a file this archive did not produce.
        logger.warn("restore.media_conflict", { jobId: job.id, key: line.key });
        continue;
      }
      written += 1;
      continue;
    }

    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, bytes);
    written += 1;
  }

  return {
    read: chunk.lines.length,
    written,
    nextOffset: chunk.nextOffset,
    done: chunk.done,
  };
}

/**
 * Applies shared-curriculum links recorded during the write phase. Both ends
 * must exist on this server, and aliases that would form a chain are dropped.
 */
async function applyClassAliases(job: DataTransferJob) {
  let raw: string;
  try {
    raw = await readFile(resolveBackupPath(classAliasKey(job.id)), "utf8");
  } catch {
    return;
  }

  const desired = new Map<string, string>();
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as { id?: unknown; curriculumClassId?: unknown };
      if (typeof row.id === "string" && typeof row.curriculumClassId === "string") {
        desired.set(row.id, row.curriculumClassId);
      }
    } catch {
      continue;
    }
  }
  if (desired.size === 0) return;

  const ids = [...new Set([...desired.keys(), ...desired.values()])];
  const present = await existingIds("class", ids);
  for (const [id, ownerId] of desired) {
    if (id === ownerId) continue;
    if (!present.has(id) || !present.has(ownerId)) continue;
    // An owner that is itself linked would create a chain the app never allows.
    if (desired.has(ownerId)) continue;
    await db.class.update({
      where: { id },
      data: { curriculumClassId: ownerId },
    });
  }
}

async function finishRestore(job: DataTransferJob, cursor: RestoreCursor) {
  await applyClassAliases(job);
  const meta = metaOf(job);
  const finished = await db.dataTransferJob.update({
    where: { id: job.id },
    data: {
      status: "SUCCEEDED",
      phase: "done",
      finishedAt: new Date(),
      cursor: { ...cursor, phase: "finish" } satisfies RestoreCursor,
    },
  });

  await recordAudit({
    action: "restore.completed",
    entityType: "DataTransferJob",
    entityId: job.id,
    institutionId: job.institutionId,
    actorId: job.actorId,
    metadata: {
      categories: jobCategories(job),
      written: meta.written ?? {},
      skipped: meta.skipped ?? 0,
    },
  });

  await removeBackupDir(restoreRoot(job.id)).catch(() => undefined);
  return finished;
}

export async function runRestoreStep(jobId: string): Promise<JobSnapshot> {
  const loaded = await db.dataTransferJob.findUnique({ where: { id: jobId } });
  if (!loaded) throw new Error("Restore job not found.");
  if (loaded.kind !== "RESTORE") throw new Error("Not a restore job.");
  if (isTerminal(loaded.status)) return restoreSnapshot(loaded);

  const job =
    loaded.status === "RUNNING"
      ? loaded
      : await db.dataTransferJob.update({
          where: { id: jobId },
          data: { status: "RUNNING" },
        });

  const target = jobTarget(job);
  const categories = jobCategories(job);
  const cursor = cursorOf(job);
  const meta = metaOf(job);

  try {
    if (!meta.manifest) throw new Error("This restore has no uploaded file.");

    if (cursor.phase === "prepare") {
      const built = await buildMaps(job);
      await writeFile(
        resolveBackupPath(userMapKey(job.id)),
        JSON.stringify(built.users),
        "utf8",
      );
      await writeFile(
        resolveBackupPath(roleMapKey(job.id)),
        JSON.stringify(built.roles),
        "utf8",
      );

      if (built.created > 0) {
        logger.info("restore.users_created", { jobId: job.id, count: built.created });
      }

      const updated = await db.dataTransferJob.update({
        where: { id: job.id },
        data: {
          phase: "delete",
          doneSteps: { increment: 1 },
          cursor: {
            phase: "delete",
            index: 0,
            offset: 0,
            mediaOffset: 0,
          } satisfies RestoreCursor,
        },
      });
      return restoreSnapshot(updated);
    }

    if (cursor.phase === "delete") {
      const result = await deleteChunk(job, target, categories, cursor.index);
      const updated = await db.dataTransferJob.update({
        where: { id: job.id },
        data: {
          phase: result.done ? "media" : "delete",
          doneSteps: { increment: 1 },
          cursor: {
            phase: result.done ? "media" : "delete",
            index: result.next,
            offset: 0,
            mediaOffset: 0,
          } satisfies RestoreCursor,
        },
      });
      return restoreSnapshot(updated);
    }

    if (cursor.phase === "media") {
      const result = await writeMediaChunk(job, cursor);
      const updated = await db.dataTransferJob.update({
        where: { id: job.id },
        data: {
          phase: result.done ? "write" : "media",
          doneSteps: result.read > 0 ? { increment: 1 } : undefined,
          cursor: {
            phase: result.done ? "write" : "media",
            index: 0,
            offset: 0,
            mediaOffset: result.nextOffset,
          } satisfies RestoreCursor,
        },
      });
      return restoreSnapshot(updated);
    }

    if (cursor.phase === "write") {
      const plan = writePlan(target.scope, categories);
      let index = cursor.index;
      let offset = cursor.offset;

      while (index < plan.length) {
        const entry = plan[index];
        const count = meta.manifest.entries[`${entry.category}__${entry.model}`] ?? 0;
        if (count === 0) {
          index += 1;
          offset = 0;
          continue;
        }

        const context: WriteContext = {
          job,
          target,
          manifest: meta.manifest,
          maps: await loadMaps(job),
          actorUserId: job.actorId,
          institutions:
            target.scope === "PLATFORM"
              ? new Set(
                  (await db.institution.findMany({ select: { id: true } })).map(
                    (row) => row.id,
                  ),
                )
              : null,
        };

        const result = await writeChunk(context, entry.category, entry.model, offset);
        const written = { ...(meta.written ?? {}) };
        written[`${entry.category}__${entry.model}`] =
          (written[`${entry.category}__${entry.model}`] ?? 0) + result.rows;

        const nextIndex = result.done ? index + 1 : index;
        const nextOffset = result.done ? 0 : result.offset;

        const updated = await db.dataTransferJob.update({
          where: { id: job.id },
          data: {
            phase: nextIndex >= plan.length ? "finish" : "write",
            doneSteps: { increment: 1 },
            rowCounts: written,
            cursor: {
              phase: nextIndex >= plan.length ? "finish" : "write",
              index: nextIndex,
              offset: nextOffset,
              mediaOffset: 0,
            } satisfies RestoreCursor,
            meta: {
              ...meta,
              written,
              skipped: (meta.skipped ?? 0) + result.skipped,
            } satisfies RestoreMeta,
          },
        });
        return restoreSnapshot(updated);
      }

      await db.dataTransferJob.update({
        where: { id: job.id },
        data: { phase: "finish", cursor: { ...cursor, phase: "finish" } },
      });
      return restoreSnapshot(await finishRestore(job, { ...cursor, phase: "finish" }));
    }

    const finished = await finishRestore(job, cursor);
    return restoreSnapshot(finished);
  } catch (error) {
    if (cursor.phase === "prepare") {
      await removeBackupDir(restoreRoot(job.id)).catch(() => undefined);
    }
    const message =
      error instanceof Error ? error.message : "The restore failed.";
    logger.error("restore.step_failed", error, { jobId: job.id, phase: cursor.phase });
    const failed = await db.dataTransferJob.update({
      where: { id: job.id },
      data: { status: "FAILED", error: message, finishedAt: new Date() },
    });
    return restoreSnapshot(failed);
  }
}

export async function deleteRestoreJob(jobId: string) {
  const job = await db.dataTransferJob.findUnique({ where: { id: jobId } });
  if (!job) return;
  await db.dataTransferJob.delete({ where: { id: jobId } });
  await removeBackupDir(restoreRoot(job.id)).catch(() => undefined);
}
