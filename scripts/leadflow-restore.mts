// ============================================================
// LeadFlow — database restore (self-hosted / direct Postgres)
//
// Companion to leadflow-backup.mts. Restores a plain-SQL dump
// produced by pg_dump into the database named by DATABASE_URL.
//
//   DATABASE_URL  Target Postgres connection string (direct, 5432).
//   BACKUP_DIR    Directory the dump lives in (default: ./backups).
//
// Usage:
//   npm run restore -- leadflow-2026-01-01T00-00-00-000Z.sql
//   npm run restore -- /abs/path/to/dump.sql
//
// This OVERWRITES the target database. It requires an explicit
// `--force` confirmation to prevent accidental data loss:
//   npm run restore -- leadflow-<stamp>.sql --force
//
// Requires the PostgreSQL client tools (`psql`) on PATH.
// ============================================================

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

function fail(message: string): never {
  console.error(`[restore] ${message}`);
  process.exit(1);
}

function run(command: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", (err) => {
      console.error(`[restore] failed to start ${command}: ${err.message}`);
      resolve(127);
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const force = argv.includes("--force");
  const fileArg = argv.find((a) => !a.startsWith("--"));

  if (!fileArg) {
    fail("No dump file specified. Usage: npm run restore -- <dump.sql> [--force]");
  }
  if (!force) {
    fail(
      "Refusing to restore without --force. This OVERWRITES the target " +
        "database. Re-run with --force to confirm: " +
        `npm run restore -- ${fileArg} --force`,
    );
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    fail(
      "DATABASE_URL is not set. Export the direct Postgres connection " +
        "string for the target database, then re-run.",
    );
  }

  const resolved = path.isAbsolute(fileArg)
    ? fileArg
    : path.resolve(process.env.BACKUP_DIR ?? "backups", fileArg);

  if (!existsSync(resolved)) {
    fail(`Dump file not found: ${resolved}`);
  }

  console.log(`[restore] psql < ${resolved}`);
  const code = await run("psql", [databaseUrl, "-f", resolved, "-v", "ON_ERROR_STOP=1"]);

  if (code !== 0) {
    fail(`psql exited with code ${code}.`);
  }
  console.log("[restore] done.");
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
