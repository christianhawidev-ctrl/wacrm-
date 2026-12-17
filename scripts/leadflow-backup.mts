// ============================================================
// LeadFlow — database backup (self-hosted / direct Postgres)
//
// This is the self-hosted half of P10 (install + backup). The app
// runs in Docker against an external Supabase instance (cloud or a
// self-hosted Supabase stack). Backing up means dumping that
// Postgres database.
//
//   DATABASE_URL  Postgres connection string for your database.
//                 For Supabase this is the *direct* (port 5432)
//                 connection string from Project Settings →
//                 Database → Connection string → URI. The
//                 transaction-pooler (6543) will not accept
//                 `pg_dump`, so use the direct connection.
//   BACKUP_DIR    Output directory (default: ./backups).
//
// For MANAGED Supabase (cloud), prefer Supabase's built-in nightly
// backups / Point-in-Time Recovery instead of this script — see
// docs/leadflow/backup-restore.md. This script is for self-hosted
// Postgres where you own the dump.
//
// Requires the PostgreSQL client tools (`pg_dump`) on PATH.
// ============================================================

import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

function fail(message: string): never {
  console.error(`[backup] ${message}`);
  process.exit(1);
}

function run(
  command: string,
  args: string[],
): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", (err) => {
      console.error(`[backup] failed to start ${command}: ${err.message}`);
      resolve(127);
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    fail(
      "DATABASE_URL is not set. Export the direct Postgres connection " +
        "string for your database, then re-run.\n" +
        "  Example: export DATABASE_URL='postgresql://postgres:...@db.example.com:5432/postgres'",
    );
  }

  const outDir = path.resolve(process.env.BACKUP_DIR ?? "backups");
  mkdirSync(outDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outFile = path.join(outDir, `leadflow-${stamp}.sql`);

  console.log(`[backup] pg_dump → ${outFile}`);
  const code = await run("pg_dump", [
    "--no-owner",
    "--clean",
    "--if-exists",
    "--format=plain",
    "--file",
    outFile,
    databaseUrl,
  ]);

  if (code !== 0) {
    fail(`pg_dump exited with code ${code}.`);
  }

  console.log(`[backup] done: ${outFile}`);
  console.log(
    "[backup] Tip: compress with `gzip ${outFile}` for archival, or " +
      "restore later with `npm run restore -- " +
      path.basename(outFile) +
      "`.",
  );
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
