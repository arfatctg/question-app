// Restores a backup produced by scripts/backup.mjs.
//
// Usage:
//   node scripts/restore.mjs storage/backups/<timestamp> --yes
//   node scripts/restore.mjs storage/backups/<timestamp> --yes --db=question_app_drill
//
// Without --yes the script prints what it would do and exits. Checksums in
// manifest.json are verified before anything is overwritten.
//
// Env: BACKUP_CONTAINER (default question-app-db), BACKUP_DB_USER (default postgres)

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const CONTAINER = process.env.BACKUP_CONTAINER ?? "question-app-db";
const USER = process.env.BACKUP_DB_USER ?? "postgres";

function parseArgs(argv) {
  const args = { dir: null, yes: false, db: null, files: true };
  for (const arg of argv) {
    if (arg === "--yes" || arg === "-y") args.yes = true;
    else if (arg === "--no-files") args.files = false;
    else if (arg.startsWith("--db=")) args.db = arg.slice("--db=".length);
    else if (!arg.startsWith("-")) args.dir = arg;
  }
  return args;
}

function docker(args, options = {}) {
  const result = spawnSync("docker", args, {
    maxBuffer: 512 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const stderr = Buffer.isBuffer(result.stderr)
      ? result.stderr.toString("utf8")
      : (result.stderr ?? "");
    throw new Error(`docker ${args.slice(0, 3).join(" ")} failed: ${stderr.trim()}`);
  }
  return result;
}

async function sha256(file) {
  return createHash("sha256").update(await readFile(file)).digest("hex");
}

async function verify(dir, manifest) {
  for (const entry of Object.values(manifest.artifacts)) {
    if (!entry) continue;
    const file = path.join(dir, entry.file);
    if (!existsSync(file)) throw new Error(`Missing artifact: ${file}`);
    if ((await stat(file)).size !== entry.bytes) {
      throw new Error(`Size mismatch for ${entry.file}`);
    }
    if ((await sha256(file)) !== entry.sha256) {
      throw new Error(`Checksum mismatch for ${entry.file}`);
    }
  }
}

function databaseExists(name) {
  const result = docker([
    "exec",
    CONTAINER,
    "psql",
    "-U",
    USER,
    "-d",
    "postgres",
    "-t",
    "-A",
    "-c",
    `SELECT 1 FROM pg_database WHERE datname = '${name.replaceAll("'", "''")}'`,
  ]);
  return result.stdout.toString("utf8").trim() === "1";
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.dir) {
    console.error("Usage: node scripts/restore.mjs <backup-dir> --yes [--db=name] [--no-files]");
    process.exit(1);
  }

  const manifestPath = path.join(args.dir, "manifest.json");
  if (!existsSync(manifestPath)) {
    throw new Error(`No manifest.json in ${args.dir}`);
  }
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const target = args.db ?? manifest.database;

  await verify(args.dir, manifest);

  console.log(`Backup:   ${args.dir} (created ${manifest.createdAt})`);
  console.log(`Database: ${target} in ${CONTAINER}`);
  console.log(
    `Files:    ${args.files ? "uploads + imports/exports/books will be restored" : "skipped"}`,
  );

  if (!args.yes) {
    console.log("\nDry run. Re-run with --yes to restore.");
    return;
  }

  const dumpPath = path.join(args.dir, manifest.artifacts.database.file);
  const dump = await readFile(dumpPath);

  if (!databaseExists(target)) {
    docker([
      "exec",
      CONTAINER,
      "psql",
      "-U",
      USER,
      "-d",
      "postgres",
      "-c",
      `CREATE DATABASE "${target.replaceAll('"', '""')}"`,
    ]);
    console.log(`Created database ${target}.`);
  }

  console.log("Restoring database…");
  // Terminates open connections so --clean can drop every object.
  spawnSync(
    "docker",
    [
      "exec",
      CONTAINER,
      "psql",
      "-U",
      USER,
      "-d",
      "postgres",
      "-c",
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${target.replaceAll("'", "''")}'`,
    ],
    { stdio: "ignore" },
  );

  const restored = docker(
    [
      "exec",
      "-i",
      CONTAINER,
      "pg_restore",
      "-U",
      USER,
      "-d",
      target,
      "--clean",
      "--if-exists",
      "--no-owner",
      "--no-privileges",
    ],
    { input: dump },
  );
  const warnings = restored.stderr.toString("utf8").trim();
  if (warnings) console.log(warnings);

  if (args.files) {
    console.log("Restoring uploaded files…");
    for (const entry of [manifest.artifacts.uploads, manifest.artifacts.files]) {
      if (!entry) continue;
      const result = spawnSync("tar", ["-xzf", path.join(args.dir, entry.file)], {
        stdio: "inherit",
      });
      if (result.status !== 0) throw new Error(`tar failed for ${entry.file}`);
    }
  }

  console.log("\nRestore complete.");
}

await main();
