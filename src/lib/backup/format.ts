import { z } from "zod";

import { isCategoryKey, MODELS } from "./categories";
import type {
  BackupCategoryKey,
  BackupHeader,
  BackupLine,
  BackupModelKey,
  EndLine,
  MediaLine,
  ParsedLine,
  Row,
  UserRecord,
} from "./types";

export const BACKUP_FORMAT = "question-app-backup";
export const BACKUP_VERSION = 1;
export const BACKUP_EXTENSION = ".qab.jsonl";
export const BACKUP_MIME = "application/x-ndjson";

/** Largest single line accepted while reading: one row plus an embedded image. */
export const MAX_LINE_BYTES = 24 * 1024 * 1024;

const categoryKeySchema = z
  .string()
  .refine(isCategoryKey, { message: "Unknown backup category." })
  .transform((value) => value as BackupCategoryKey);

const modelKeySchema = z
  .string()
  .refine((value) => Object.hasOwn(MODELS, value), {
    message: "Unknown backup model.",
  })
  .transform((value) => value as BackupModelKey);

const countsSchema = z.record(z.string(), z.number().int().nonnegative());

const headerSchema = z.strictObject({
  t: z.literal("meta"),
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  scope: z.enum(["INSTITUTION", "PLATFORM"]),
  createdAt: z.string().min(1),
  institution: z
    .strictObject({ id: z.string().min(1), name: z.string() })
    .nullable(),
  categories: z.array(categoryKeySchema).min(1),
  counts: countsSchema,
  appVersion: z.string().default(""),
});

const mediaSchema = z.strictObject({
  t: z.literal("media"),
  key: z.string().min(1),
  mimeType: z.string().min(1),
  sha256: z.string().min(1),
  data: z.string(),
});

const endSchema = z.strictObject({
  t: z.literal("end"),
  rows: z.number().int().nonnegative(),
  mediaBytes: z.number().int().nonnegative().default(0),
  counts: countsSchema,
});

const userSchema = z.strictObject({
  t: z.literal("user"),
  v: z.strictObject({
    id: z.string().min(1),
    name: z.string(),
    email: z.string().min(3),
    phone: z.string().nullable().default(null),
  }),
});

/** Columns that must never appear in a backup file, on any model. */
export const FORBIDDEN_FIELDS = new Set([
  "passwordHash",
  "isPlatformAdmin",
  "platformRoleId",
  "twoFactorSecret",
  "twoFactorEnabled",
  "apiKey",
  "apiKeyCipher",
  "apiKeyLast4",
]);

/**
 * An account/password hash in a backup file would be a credential leak and is
 * meaningless after restore, so a line carrying one is rejected outright.
 */
export function findForbiddenField(row: Row): string | null {
  for (const key of Object.keys(row)) {
    if (FORBIDDEN_FIELDS.has(key)) return key;
  }
  return null;
}

function parseRowLine(raw: Record<string, unknown>) {
  const category = categoryKeySchema.safeParse(raw.c);
  if (!category.success) return { ok: false as const, error: "Unknown backup category." };

  const model = modelKeySchema.safeParse(raw.m);
  if (!model.success) return { ok: false as const, error: "Unknown backup model." };

  const spec = MODELS[model.data];

  if (!raw.v || typeof raw.v !== "object" || Array.isArray(raw.v)) {
    return { ok: false as const, error: "Row is missing its value." };
  }

  const row = raw.v as Row;

  const forbidden = findForbiddenField(row);
  if (forbidden) {
    return { ok: false as const, error: `Row contains a forbidden field: ${forbidden}.` };
  }

  for (const field of spec.required) {
    const value = row[field];
    if (value === undefined || value === null) {
      return {
        ok: false as const,
        error: `${spec.model} row is missing required field "${field}".`,
      };
    }
  }

  for (const field of spec.pk) {
    if (typeof row[field] !== "string" || (row[field] as string).length === 0) {
      return { ok: false as const, error: `${spec.model} row has an invalid primary key.` };
    }
  }

  return {
    ok: true as const,
    line: {
      type: "row",
      category: category.data,
      model: model.data,
      value: row,
    } satisfies ParsedLine,
  };
}

export type ParseResult =
  | { ok: true; line: ParsedLine }
  | { ok: false; error: string };

export function parseLine(source: string): ParseResult {
  const text = source.trim();
  if (text.length === 0) return { ok: false, error: "Empty line." };

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Line is not valid JSON." };
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Line is not a backup record." };
  }

  const record = raw as Record<string, unknown>;

  switch (record.t) {
    case "meta": {
      const parsed = headerSchema.safeParse(record);
      if (!parsed.success) {
        return { ok: false, error: describeIssue(parsed.error) };
      }
      return { ok: true, line: { type: "meta", value: parsed.data } };
    }
    case "row":
      return parseRowLine(record);
    case "user": {
      const parsed = userSchema.safeParse(record);
      if (!parsed.success) return { ok: false, error: describeIssue(parsed.error) };
      return { ok: true, line: { type: "user", value: parsed.data.v satisfies UserRecord } };
    }
    case "media": {
      const parsed = mediaSchema.safeParse(record);
      if (!parsed.success) return { ok: false, error: describeIssue(parsed.error) };
      if (!isSafeMediaKey(parsed.data.key)) {
        return { ok: false, error: `Unsafe media path in backup: ${parsed.data.key}` };
      }
      return { ok: true, line: { type: "media", value: parsed.data satisfies MediaLine } };
    }
    case "end": {
      const parsed = endSchema.safeParse(record);
      if (!parsed.success) return { ok: false, error: describeIssue(parsed.error) };
      return { ok: true, line: { type: "end", value: parsed.data satisfies EndLine } };
    }
    default:
      return { ok: false, error: "Unknown backup record type." };
  }
}

function describeIssue(error: z.ZodError) {
  const first = error.issues[0];
  if (!first) return "Line does not match the backup format.";
  const where = first.path.length > 0 ? ` (${first.path.join(".")})` : "";
  return `${first.message}${where}`;
}

export type ParseHeaderResult =
  | { ok: true; header: BackupHeader }
  | { ok: false; error: string };

export function parseHeader(source: string): ParseHeaderResult {
  const result = parseLine(source);
  if (!result.ok) return result;
  if (result.line.type !== "meta") {
    return {
      ok: false,
      error: "The file does not start with a backup header — is it a Question App backup?",
    };
  }

  const header = result.line.value;

  if (!header.categories.every(isCategoryKey)) {
    return { ok: false, error: "The backup names a category this app does not know." };
  }

  if (header.scope === "INSTITUTION" && !header.institution) {
    return { ok: false, error: "An institute backup must name its institute." };
  }

  return { ok: true, header };
}

const MEDIA_KEY_PATTERN = /^(questions|institutions|books)\/[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export function isSafeMediaKey(key: string): boolean {
  if (!MEDIA_KEY_PATTERN.test(key)) return false;
  if (key.includes("..")) return false;
  if (key.includes("//")) return false;
  if (key.includes("\\")) return false;
  if (key.endsWith("/")) return false;
  if (key.length > 400) return false;
  return true;
}

export function serializeLine(line: BackupLine): string {
  return `${JSON.stringify(line)}\n`;
}

export function safeSlug(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug.length > 0 ? slug : "backup";
}

export function formatBytes(bytes: number | null | undefined): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return null;
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

export function backupFileName(label: string, createdAt: Date): string {
  const stamp = createdAt.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `question-app-backup-${safeSlug(label)}-${stamp}${BACKUP_EXTENSION}`;
}
