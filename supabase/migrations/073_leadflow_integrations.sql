-- ============================================================
-- 073_leadflow_integrations.sql — Integration Hub foundation
--
-- One account-scoped registry of outbound connections to approved
-- external systems (REST APIs, webhooks, email, accounting,
-- inventory, payments, e-commerce, calendar, ERP). V1 stores the
-- connection definition + an app-encrypted credential and provides
-- a guarded connectivity test; it does NOT ship pre-built adapters
-- for any specific third party (those arrive as separately tested
-- connectors).
--
-- Security notes:
--   * `base_url` is CHECKed to https:// at the database level —
--     the first line of defence against plaintext exfiltration.
--     The application additionally enforces an SSRF guard (private
--     / loopback / link-local hosts are rejected) before any test
--     request is made.
--   * `secret_cipher` holds AES-GCM ciphertext produced by
--     src/lib/whatsapp/encryption.ts (ENCRYPTION_KEY). Plaintext
--     never touches this table, the API responses, or the logs.
--   * Duplicate-event protection for inbound webhooks lives in
--     `integration_webhook_events` (provider event id unique per
--     connection) so redeliveries can be dropped idempotently.
--
-- Authorisation: viewer+ read, admin+ write (RLS), enforced again
-- server-side in the API routes.
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS integration_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL
    CHECK (char_length(name) BETWEEN 1 AND 80),
  -- Broad connector family. Individual third-party adapters map
  -- onto these; 'other' keeps the enum open without migrations.
  kind TEXT NOT NULL DEFAULT 'rest'
    CHECK (kind IN ('rest', 'webhook', 'email', 'accounting',
                    'inventory', 'payment', 'ecommerce', 'calendar',
                    'erp', 'whatsapp', 'other')),
  base_url TEXT NOT NULL
    CHECK (base_url ~ '^https://' AND char_length(base_url) <= 500),
  auth_type TEXT NOT NULL DEFAULT 'bearer'
    CHECK (auth_type IN ('none', 'basic', 'bearer', 'api_key')),
  -- AES-GCM ciphertext (app encryption lib). NULL iff auth_type='none'.
  secret_cipher TEXT,
  -- Never the secret itself — a short display hint ("last 4 …").
  secret_hint TEXT
    CHECK (secret_hint IS NULL OR char_length(secret_hint) <= 32),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'disabled')),
  -- Informational: scopes this connection is allowed to use.
  scopes TEXT[] NOT NULL DEFAULT '{}'::text[],
  last_test_at TIMESTAMPTZ,
  last_test_ok BOOLEAN,
  last_error TEXT
    CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, name)
);

CREATE TABLE IF NOT EXISTS integration_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  connection_id UUID REFERENCES integration_connections(id) ON DELETE CASCADE,
  -- Provider-supplied event id (or a hash of the payload when the
  -- provider has none) — the dedupe key for redeliveries.
  event_key TEXT NOT NULL
    CHECK (char_length(event_key) BETWEEN 1 AND 200),
  event_type TEXT
    CHECK (event_type IS NULL OR char_length(event_type) <= 100),
  processed BOOLEAN NOT NULL DEFAULT FALSE,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (connection_id, event_key)
);

CREATE INDEX IF NOT EXISTS idx_integration_events_account_received
  ON integration_webhook_events(account_id, received_at DESC);

DROP TRIGGER IF EXISTS set_updated_at ON integration_connections;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON integration_connections
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- RLS
-- ============================================================
ALTER TABLE integration_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS integration_connections_select ON integration_connections;
DROP POLICY IF EXISTS integration_connections_insert ON integration_connections;
DROP POLICY IF EXISTS integration_connections_update ON integration_connections;
DROP POLICY IF EXISTS integration_connections_delete ON integration_connections;

CREATE POLICY integration_connections_select ON integration_connections
  FOR SELECT USING (is_account_member(account_id));
CREATE POLICY integration_connections_insert ON integration_connections
  FOR INSERT WITH CHECK (
    is_account_member(account_id, 'admin')
    AND (created_by IS NULL OR created_by = auth.uid())
  );
CREATE POLICY integration_connections_update ON integration_connections
  FOR UPDATE USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY integration_connections_delete ON integration_connections
  FOR DELETE USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS integration_webhook_events_select ON integration_webhook_events;
DROP POLICY IF EXISTS integration_webhook_events_insert ON integration_webhook_events;

CREATE POLICY integration_webhook_events_select ON integration_webhook_events
  FOR SELECT USING (is_account_member(account_id));
-- Inbound webhook ingestion normally runs with the service role
-- (which bypasses RLS); this policy covers dashboard-side inserts
-- by agents marking/processing events.
CREATE POLICY integration_webhook_events_insert ON integration_webhook_events
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));

GRANT SELECT, INSERT, UPDATE, DELETE ON integration_connections TO authenticated;
GRANT ALL ON integration_connections TO service_role;
REVOKE ALL ON integration_connections FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON integration_webhook_events TO authenticated;
GRANT ALL ON integration_webhook_events TO service_role;
REVOKE ALL ON integration_webhook_events FROM anon;

COMMENT ON TABLE integration_connections IS
  'LeadFlow Integration Hub — approved outbound connections. Secrets are app-encrypted; base_url must be https (DB CHECK) and passes an SSRF guard before any request.';
COMMENT ON TABLE integration_webhook_events IS
  'Inbound webhook event receipts for duplicate-event protection (unique per connection + provider event key).';
