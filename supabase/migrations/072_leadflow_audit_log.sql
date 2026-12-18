-- ============================================================
-- 072_leadflow_audit_log.sql — append-only audit trail
--
-- Records sensitive operations (permission changes, key minting /
-- revocation, integration and device lifecycle, privacy-request
-- handling) so admins can answer "who did what, when" without
-- digging through application logs.
--
-- Design constraints:
--   * Append-only for the application: there is NO update or
--     delete policy, so even an admin session (which holds the
--     UPDATE grant from 064/default privileges) cannot rewrite
--     history through the API — RLS evaluates policies, not grants.
--   * Actor is always the caller (auth.uid()); the INSERT policy
--     enforces it so a client cannot forge events as another user.
--   * `actor_label` is denormalised at write time so the trail
--     stays readable after a member leaves or their email changes.
--   * metadata is size-capped JSONB; never store credentials.
--
-- Read access: admin+ only (the trail can name individuals).
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  -- Email / display name captured at write time.
  actor_label TEXT
    CHECK (actor_label IS NULL OR char_length(actor_label) <= 200),
  -- Dotted action name: 'member.role_changed', 'api_key.created',
  -- 'integration.revoked', 'device.approved', 'privacy.status_changed', …
  action TEXT NOT NULL
    CHECK (char_length(action) BETWEEN 1 AND 100),
  target_type TEXT
    CHECK (target_type IS NULL OR char_length(target_type) <= 60),
  target_id TEXT
    CHECK (target_id IS NULL OR char_length(target_id) <= 100),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'
           AND octet_length(metadata::text) <= 8192),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_account_created
  ON audit_events(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_events_account_action
  ON audit_events(account_id, action, created_at DESC);

-- ============================================================
-- RLS — read: admin+; insert: self only; no update/delete.
-- ============================================================
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_events_select ON audit_events;
DROP POLICY IF EXISTS audit_events_insert ON audit_events;

CREATE POLICY audit_events_select ON audit_events FOR SELECT
  USING (is_account_member(account_id, 'admin'));

CREATE POLICY audit_events_insert ON audit_events FOR INSERT
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND actor_user_id = auth.uid()
  );

-- No UPDATE / DELETE policy on purpose — append-only.

GRANT SELECT, INSERT ON audit_events TO authenticated;
GRANT ALL ON audit_events TO service_role;
REVOKE ALL ON audit_events FROM anon;

COMMENT ON TABLE audit_events IS
  'Append-only audit trail of sensitive operations. Admin+ read; inserts are constrained to the caller (auth.uid()). No update/delete policies — history cannot be rewritten through the API.';
