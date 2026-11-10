import { mkdir, open, rm, stat } from "node:fs/promises";
import path from "node:path";

import { MAX_LINE_BYTES } from "./format";

/** Line-delimited archives, never mixed with the operator's `storage/backups` dumps. */
const DATA_ROOT = path.join(process.cwd(), "storage", "data-backups");

const READ_SIZE = 64 * 1024;

const NEWLINE = 0x0a;

export function backupStorageRoot() {
  return DATA_ROOT;
}

/** Resolves a key under `storage/data-backups`, refusing anything that escapes it. */
export function resolveBackupPath(key: string) {
  const absolute = path.resolve(DATA_ROOT, key);
  if (absolute !== DATA_ROOT && !absolute.startsWith(`${DATA_ROOT}${path.sep}`)) {
    throw new Error("Invalid backup storage key.");
  }
  return absolute;
}

export async function ensureBackupDir(key: string) {
  const absolute = resolveBackupPath(key);
  await mkdir(absolute, { recursive: true });
  return absolute;
}

export async function removeBackupFile(key: string) {
  await rm(resolveBackupPath(key), { force: true });
}

export async function removeBackupDir(key: string) {
  await rm(resolveBackupPath(key), { force: true, recursive: true });
}

export async function backupFileSize(key: string) {
  try {
    const info = await stat(resolveBackupPath(key));
    return info.size;
  } catch {
    return null;
  }
}

export type LineChunk = {
  lines: string[];
  /** Byte offset to pass to the next call. */
  nextOffset: number;
  done: boolean;
  bytes: number;
};

/**
 * Reads at most `maxLines` complete lines starting at a byte offset.
 *
 * The returned offset always points at the first byte after the last line that
 * was returned, so an interrupted job resumes exactly where it stopped.
 */
export async function readLineChunk(
  key: string,
  start: number,
  maxLines: number,
): Promise<LineChunk> {
  const filePath = resolveBackupPath(key);
  const handle = await open(filePath, "r");

  try {
    const { size } = await handle.stat();
    if (start >= size) {
      return { lines: [], nextOffset: start, done: true, bytes: 0 };
    }

    const lines: string[] = [];
    let offset = start;
    let carry = Buffer.alloc(0);
    let done = false;

    while (lines.length < maxLines) {
      const want = Math.min(READ_SIZE, size - offset);
      if (want <= 0) {
        done = true;
        break;
      }

      const buffer = Buffer.allocUnsafe(want);
      const { bytesRead } = await handle.read(buffer, 0, want, offset);
      if (bytesRead === 0) {
        done = true;
        break;
      }

      offset += bytesRead;
      const chunk = Buffer.concat([carry, buffer.subarray(0, bytesRead)]);

      let from = 0;
      while (lines.length < maxLines) {
        const newline = chunk.indexOf(NEWLINE, from);
        if (newline === -1) break;
        lines.push(chunk.toString("utf8", from, newline));
        from = newline + 1;
      }

      carry = chunk.subarray(from);

      if (carry.length > MAX_LINE_BYTES) {
        throw new Error("A line in the backup file is too large to read.");
      }
    }

    if (done && carry.length > 0 && lines.length < maxLines) {
      lines.push(carry.toString("utf8"));
      carry = Buffer.alloc(0);
    }

    return {
      lines,
      nextOffset: offset - carry.length,
      done,
      bytes: offset - start,
    };
  } finally {
    await handle.close();
  }
}

/** Reads just the first line — the backup header. */
export async function readFirstLine(key: string, limit = MAX_LINE_BYTES) {
  const filePath = resolveBackupPath(key);
  const handle = await open(filePath, "r");

  try {
    const buffer = Buffer.allocUnsafe(limit);
    const { bytesRead } = await handle.read(buffer, 0, limit, 0);
    const text = buffer.toString("utf8", 0, bytesRead);
    const newline = text.indexOf("\n");
    if (newline === -1 && bytesRead >= limit) {
      throw new Error("The backup file has no readable header.");
    }
    return newline === -1 ? text : text.slice(0, newline);
  } finally {
    await handle.close();
  }
}
