// Creates a restorable backup of the database and every file the app writes.
//
// Output: storage/backups/<timestamp>/
//   database.dump    pg_dump custom-format archive
//   uploads.tar.gz   public/uploads (question images, logos, extraction pages)
//   files.tar.gz     storage/imports, storage/exports and storage/books
//   manifest.json    sizes, checksums and row counts for verification
//
// Env: BACKUP_CONTAINER (default question-app-db), BACKUP_DB (default question_app),
//      BACKUP_DB_USER (default postgres), BACKUP_KEEP (days to retain, default 14)

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const CONTAINER = process.env.BACKUP_CONTAINER ?? "question-app-db";
const DATABASE = process.env.BACKUP_DB ?? "question_app";
const USER = process.env.BACKUP_DB_USER ?? "postgres";
const KEEP_DAYS = Number(process.env.BACKUP_KEEP ?? "14");

// Mapped table names, not Prisma model names.
const COUNTED_TABLES = [
  "institutions",
  "users",
  "memberships",
  "questions",
  "exams",
  "papers",
  "paper_items",
  "subscriptions",
  "books",
  "book_chapters",
  "book_contents",
  "book_content_reports",
  "book_extraction_jobs",
  "book_extraction_chunks",
];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: options.encoding ?? "buffer",
    stdio: options.stdio ?? "pipe",
    maxBuffer: 512 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}

function docker(args, options) {
  const result = run("docker", args, options);
  if (result.status !== 0) {
    const stderr = Buffer.isBuffer(result.stderr)
      ? result.stderr.toString("utf8")
      : (result.stderr ?? "");
    throw new Error(`docker ${args.slice(0, 3).join(" ")} failed: ${stderr.trim()}`);
  }
  return result;
}

async function sha256(file) {
  const bytes = await readFile(file);
  return createHash("sha256").update(bytes).digest("hex");
}

function tableCounts() {
  const sql = COUNTED_TABLES.map(
    (table) => `SELECT '${table}' AS name, count(*)::bigint AS total FROM "${table}"`,
  ).join(" UNION ALL ");
  const result = docker([
    "exec",
    CONTAINER,
    "psql",
    "-U",
    USER,
    "-d",
    DATABASE,
    "-t",
    "-A",
    "-F",
    ",",
    "-c",
    sql,
  ]);
  const counts = {};
  for (const line of result.stdout.toString("utf8").trim().split("\n")) {
    const [name, total] = line.split(",");
    if (name) counts[name] = Number(total);
  }
  return counts;
}

async function archive(name, sources, outputDir) {
  const present = sources.filter((source) => existsSync(source));
  if (present.length === 0) return null;

  const target = path.join(outputDir, name);
  const result = spawnSync("tar", ["-czf", target, ...present], {
    stdio: "pipe",
    maxBuffer: 512 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`tar failed: ${result.stderr?.toString("utf8").trim()}`);
  }
  return target;
}

async function pruneBackups(root, keepDays) {
  if (!Number.isFinite(keepDays) || keepDays <= 0) return [];
  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  const removed = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(root, entry.name);
    const info = await stat(full);
    if (info.mtimeMs < cutoff) {
      const { rm } = await import("node:fs/promises");
      await rm(full, { recursive: true, force: true });
      removed.push(entry.name);
    }
  }
  return removed;
}

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const root = path.join("storage", "backups");
  const outputDir = path.join(root, stamp);
  await mkdir(outputDir, { recursive: true });

  process.stdout.write(`Backing up database "${DATABASE}" from ${CONTAINER}…\n`);
  const dumpPath = path.join(outputDir, "database.dump");
  const dump = spawnSync(
    "docker",
    ["exec", CONTAINER, "pg_dump", "-U", USER, "-d", DATABASE, "-Fc"],
    { maxBuffer: 512 * 1024 * 1024 },
  );
  if (dump.error) throw dump.error;
  if (dump.status !== 0) {
    throw new Error(`pg_dump failed: ${dump.stderr?.toString("utf8").trim()}`);
  }
  await writeFile(dumpPath, dump.stdout);

  process.stdout.write("Archiving uploaded files…\n");
  const uploads = await archive("uploads.tar.gz", ["public/uploads"], outputDir);
  const files = await archive(
    "files.tar.gz",
    ["storage/imports", "storage/exports", "storage/books"],
    outputDir,
  );

  const counts = tableCounts();
  const manifest = {
    createdAt: new Date().toISOString(),
    database: DATABASE,
    tables: counts,
    artifacts: {
      database: {
        file: path.basename(dumpPath),
        bytes: (await stat(dumpPath)).size,
        sha256: await sha256(dumpPath),
      },
      uploads: uploads
        ? {
            file: path.basename(uploads),
            bytes: (await stat(uploads)).size,
            sha256: await sha256(uploads),
          }
        : null,
      files: files
        ? {
            file: path.basename(files),
            bytes: (await stat(files)).size,
            sha256: await sha256(files),
          }
        : null,
    },
  };

  await writeFile(
    path.join(outputDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8",
  );

  const removed = await pruneBackups(root, KEEP_DAYS);

  process.stdout.write(`\nBackup written to ${outputDir}\n`);
  for (const [table, total] of Object.entries(counts)) {
    process.stdout.write(`  ${table}: ${total}\n`);
  }
  if (removed.length) {
    process.stdout.write(`Pruned ${removed.length} backup(s) older than ${KEEP_DAYS} days.\n`);
  }
}

await main();
