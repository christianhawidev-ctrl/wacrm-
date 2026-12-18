# LeadFlow — Backup & Restore

LeadFlow persists all data in a Postgres database. The app itself runs
in Docker (`docker-compose.yml`) against an **external Supabase
instance** — either Supabase Cloud or a self-hosted Supabase stack.
This document covers how to back up and restore that database.

> **Scope (honest note).** The scripts in `scripts/` are *operational
> tooling*. They shell out to the PostgreSQL client tools (`pg_dump`,
> `psql`) and require a reachable database and those binaries on
> `PATH`. They are **not** a substitute for a managed backup service,
> and they are not exercised by the automated test suite (which has no
> database). Run them against a real database in your environment.

## 1. Get the direct connection string

For Supabase, use the **direct** connection (port `5432`), **not** the
transaction pooler (port `6543`) — `pg_dump`/`psql` open many
short-lived connections that the pooler rejects.

```
Project Settings → Database → Connection string → URI (direct)
```

It looks like:

```
postgresql://postgres.<PROJECT>:<PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres
```

Export it for the session:

```bash
export DATABASE_URL='postgresql://...'
```

## 2. Self-hosted backup (this repo)

```bash
npm run backup                 # → ./backups/leadflow-<timestamp>.sql
BACKUP_DIR=/var/backups npm run backup
```

The script runs `pg_dump --clean --if-exists --no-owner` and writes a
plain-SQL dump. Compress for archival with `gzip`.

### Restore (self-hosted)

```bash
# Refuses to run without --force (this OVERWRITES the database)
npm run restore -- leadflow-2026-01-01T00-00-00-000Z.sql --force
npm run restore -- /abs/path/to/dump.sql --force
```

Restore uses `psql -v ON_ERROR_STOP=1`.

## 3. Managed / Supabase Cloud

For **Supabase Cloud**, prefer the platform-native backups — they are
more reliable and include Point-in-Time Recovery (PITR) on paid plans:

- **Dashboard:** Project Settings → Database → Backups (nightly +
  on-demand).
- **PITR:** restore to any second within the retention window.
- **CLI:** `supabase db dump` for ad-hoc logical dumps.

The `scripts/leadflow-backup.mts` / `leadflow-restore.mts` helpers
above also work against a Cloud database if you supply its direct
`DATABASE_URL`, but the managed backups should remain your primary
strategy.

## 4. What is (and isn't) covered

| Concern                | Status                                                        |
| --------------------- | ------------------------------------------------------------ |
| Logical dump/restore  | ✅ `scripts/leadflow-backup.mts`, `leadflow-restore.mts`      |
| Supabase native backup| ✅ Use dashboard / PITR (managed)                            |
| Automated backup CI   | ⚠️ Not configured — schedule `npm run backup` externally     |
| Storage buckets       | ⚠️ Database dump does **not** include `storage.objects` blobs; back those up separately per your storage backend |
| Encryption-at-rest    | ⚠️ Provided by your Postgres/Supabase layer, not this repo   |
