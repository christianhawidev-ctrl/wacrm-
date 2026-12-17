import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Regression guard for the LeadFlow RLS posture (migrations 071–076).
//
// The migrations.yml CI replays the schema against a clean Postgres and
// runs supabase/ci/tenant-write-checks.sql — that proves the policies
// *behave* correctly. This unit test proves the migrations *declare* the
// posture we require, so a migration that silently drops a policy (or
// grants `anon`) fails CI even before the DB check runs.

const migrationsDir = join(process.cwd(), 'supabase', 'migrations');

const tables: Record<string, string> = {
  tasks: '071_leadflow_tasks.sql',
  audit_events: '072_leadflow_audit_log.sql',
  integration_connections: '073_leadflow_integrations.sql',
  integration_webhook_events: '073_leadflow_integrations.sql',
  device_registrations: '074_leadflow_devices.sql',
  privacy_requests: '075_leadflow_privacy.sql',
};

function read(name: string): string {
  return readFileSync(join(migrationsDir, name), 'utf8');
}

describe('LeadFlow RLS migration posture (071–076)', () => {
  for (const [table, file] of Object.entries(tables)) {
    const sql = read(file);

    it(`${table} (${file}) enables row level security`, () => {
      expect(sql).toMatch(
        new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`, 'i')
      );
    });

    it(`${table} (${file}) defines at least one policy`, () => {
      expect(sql).toMatch(new RegExp(`CREATE POLICY .* ON ${table}`, 'i'));
    });

    it(`${table} (${file}) revokes anon access`, () => {
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON ${table} FROM anon`, 'i'));
    });

    it(`${table} (${file}) never grants anon`, () => {
      const grants = sql.match(/GRANT[^;]*TO\s+anon/gi) ?? [];
      const forTable = grants.filter((g) =>
        new RegExp(`ON\\s+${table}\\b`, 'i').test(g)
      );
      expect(forTable).toEqual([]);
    });

    it(`${table} (${file}) scopes writes to account members`, () => {
      // Every LeadFlow table must reference the membership helper in at
      // least one policy — that is what makes it account-scoped.
      expect(sql).toMatch(/is_account_member\(/i);
    });
  }

  it('redeem_invitation (077) keeps a safe search_path and no PUBLIC grant', () => {
    const sql = read('077_leadflow_redeem_guards.sql');
    expect(sql).toMatch(/SET search_path\s*=\s*public/i);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.redeem_invitation/i);
    expect(sql).not.toMatch(
      /GRANT[^;]*ON FUNCTION public\.redeem_invitation[^;]*PUBLIC/i
    );
  });
});
