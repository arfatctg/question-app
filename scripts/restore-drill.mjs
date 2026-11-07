// Backup/restore drill: takes a fresh backup, restores it into a throwaway
// database, compares row counts with the source, then drops the scratch DB.
//
// Usage:
//   npm run drill:backup
//   node scripts/restore-drill.mjs --from=storage/backups/<timestamp>
//
// Env: BACKUP_CONTAINER (default question-app-db), BACKUP_DB (default question_app),
//      BACKUP_DB_USER (default postgres)

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";

const CONTAINER = process.env.BACKUP_CONTAINER ?? "question-app-db";
const SOURCE = process.env.BACKUP_DB ?? "question_app";
const USER = process.env.BACKUP_DB_USER ?? "postgres";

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
];

function docker(args) {
  const result = spawnSync("docker", args, { maxBuffer: 512 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `docker ${args.slice(0, 3).join(" ")} failed: ${result.stderr?.toString("utf8").trim()}`,
    );
  }
  return result.stdout.toString("utf8");
}

function counts(database) {
  const sql = COUNTED_TABLES.map(
    (table) => `SELECT '${table}' AS name, count(*)::bigint AS total FROM "${table}"`,
  ).join(" UNION ALL ");
  const output = docker([
    "exec",
    CONTAINER,
    "psql",
    "-U",
    USER,
    "-d",
    database,
    "-t",
    "-A",
    "-F",
    ",",
    "-c",
    sql,
  ]);
  const result = {};
  for (const line of output.trim().split("\n")) {
    const [name, total] = line.split(",");
    if (name) result[name] = Number(total);
  }
  return result;
}

async function latestBackup() {
  const root = path.join("storage", "backups");
  if (!existsSync(root)) return null;
  const entries = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return entries.length ? path.join(root, entries.at(-1)) : null;
}

async function main() {
  const fromArg = process.argv.find((arg) => arg.startsWith("--from="));
  let backupDir = fromArg?.slice("--from=".length) ?? null;

  if (!backupDir) {
    console.log("Taking a fresh backup…");
    const backup = spawnSync("node", ["scripts/backup.mjs"], {
      stdio: "inherit",
    });
    if (backup.status !== 0) throw new Error("Backup failed, drill aborted.");
    backupDir = await latestBackup();
    if (!backupDir) throw new Error("No backup directory was produced.");
  }

  if (!existsSync(path.join(backupDir, "manifest.json"))) {
    throw new Error(`No manifest.json in ${backupDir}`);
  }

  const scratch = `question_app_drill_${Date.now().toString(36)}`;
  let created = false;

  try {
    console.log(`\nRestoring ${backupDir} into ${scratch}…`);
    const restore = spawnSync(
      "node",
      ["scripts/restore.mjs", backupDir, "--yes", `--db=${scratch}`, "--no-files"],
      { stdio: "inherit" },
    );
    created = true;
    if (restore.status !== 0) throw new Error("Restore failed.");

    const sourceCounts = counts(SOURCE);
    const restoredCounts = counts(scratch);

    let mismatches = 0;
    console.log("\nTable                        source   restored");
    for (const table of COUNTED_TABLES) {
      const before = sourceCounts[table] ?? 0;
      const after = restoredCounts[table] ?? 0;
      const ok = before === after;
      if (!ok) mismatches += 1;
      console.log(
        `${table.padEnd(28)} ${String(before).padStart(6)}   ${String(after).padStart(6)} ${ok ? "ok" : "MISMATCH"}`,
      );
    }

    if (mismatches) {
      throw new Error(`${mismatches} table(s) did not match after restore.`);
    }

    console.log("\nDrill passed: the backup restores to an identical database.");
  } finally {
    if (created) {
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
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${scratch}'`,
        ],
        { stdio: "ignore" },
      );
      const drop = spawnSync(
        "docker",
        ["exec", CONTAINER, "psql", "-U", USER, "-d", "postgres", "-c", `DROP DATABASE IF EXISTS "${scratch}"`],
        { stdio: "ignore" },
      );
      console.log(
        drop.status === 0
          ? `Dropped scratch database ${scratch}.`
          : `Could not drop ${scratch}; remove it manually.`,
      );
    }
  }
}

await main();
