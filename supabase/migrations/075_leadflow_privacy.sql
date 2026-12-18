-- ============================================================
-- 075_leadflow_privacy.sql — Global Trust & Privacy Centre
--
-- Data-subject request tracking (access / deletion / correction /
-- objection) plus the incident log an operator needs when
-- responding to a breach. This is an operational foundation, NOT
-- a compliance certification: jurisdiction profiles (Kenya, EU,
-- UK, US, …) are configuration data documented in
-- docs/leadflow/privacy.md, and unverified jurisdictions are
-- explicitly marked as not approved for production.
--
-- Authorisation: agent+ create/read (staff triage requests),
-- admin+ update status / close. No delete policy — request
-- history is retained as compliance evidence (retention handled
-- by the operator's documented retention schedule).
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS privacy_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL
    CHECK (kind IN ('access', 'deletion', 'correction', 'objection')),
  -- Data subject (customer/employee) the request concerns.
  subject_name TEXT
    CHECK (subject_name IS NULL OR char_length(subject_name) <= 200),
  subject_email TEXT
    CHECK (subject_email IS NULL OR char_length(subject_email) <= 320),
  -- Free-form link to the internal record (contact id, employee
  -- email, …). Kept as text so the table stays decoupled from any
  -- one module's schema.
  subject_ref TEXT
    CHECK (subject_ref IS NULL OR char_length(subject_ref) <= 200),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'completed', 'rejected')),
  notes TEXT
    CHECK (notes IS NULL OR char_length(notes) <= 4000),
  requested_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  handled_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_privacy_requests_account_status
  ON privacy_requests(account_id, status, created_at DESC);

DROP TRIGGER IF EXISTS set_updated_at ON privacy_requests;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON privacy_requests
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- RLS
-- ============================================================
ALTER TABLE privacy_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS privacy_requests_select ON privacy_requests;
DROP POLICY IF EXISTS privacy_requests_insert ON privacy_requests;
DROP POLICY IF EXISTS privacy_requests_update ON privacy_requests;

CREATE POLICY privacy_requests_select ON privacy_requests FOR SELECT
  USING (is_account_member(account_id, 'agent'));
CREATE POLICY privacy_requests_insert ON privacy_requests FOR INSERT
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND (requested_by IS NULL OR requested_by = auth.uid())
  );
CREATE POLICY privacy_requests_update ON privacy_requests FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));
-- No DELETE policy — request history is compliance evidence.

GRANT SELECT, INSERT, UPDATE ON privacy_requests TO authenticated;
GRANT ALL ON privacy_requests TO service_role;
REVOKE ALL ON privacy_requests FROM anon;

COMMENT ON TABLE privacy_requests IS
  'LeadFlow Privacy Centre — data-subject requests (access/deletion/correction/objection) with status tracking. Append-friendly: no delete policy.';
