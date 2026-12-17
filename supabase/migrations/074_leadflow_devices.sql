-- ============================================================
-- 074_leadflow_devices.sql — hardware connector registry
--
-- Foundation for the LeadFlow hardware connector framework
-- (barcode scanners, receipt/label printers, supported POS
-- devices, authorized workstations). This table is the registry
-- and lifecycle state only — it does not implement any device
-- protocol, and no device type is claimed as compatible until it
-- has been tested against real hardware (see
-- docs/leadflow/hardware-connectors.md).
--
-- Lifecycle: register (pending) → owner/admin approves →
-- device authenticates with its opaque `device_key` → immediate
-- revocation possible at any time. A local gateway component is a
-- future addition; it will present `device_key` over TLS and act
-- only on explicitly registered device commands — no arbitrary
-- remote commands, ever.
--
-- Authorisation: agent+ register, admin+ approve/revoke/delete,
-- members can view (health / last_seen visibility).
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS device_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- Opaque credential shown once at registration and presented by
  -- the device/gateway. Only its SHA-256 hash is persisted here —
  -- the plaintext is returned exactly once and never stored.
  device_key_hash TEXT NOT NULL UNIQUE
    CHECK (char_length(device_key_hash) BETWEEN 32 AND 200),
  name TEXT NOT NULL
    CHECK (char_length(name) BETWEEN 1 AND 80),
  kind TEXT NOT NULL
    CHECK (kind IN ('barcode_scanner', 'receipt_printer',
                    'label_printer', 'pos_terminal', 'workstation')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'revoked')),
  -- Optional public-key / factory fingerprint for pinning.
  public_fingerprint TEXT
    CHECK (public_fingerprint IS NULL OR char_length(public_fingerprint) <= 200),
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  -- Small JSON blob for health telemetry (battery, firmware, …).
  health JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(health) = 'object'
           AND octet_length(health::text) <= 4096),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, name)
);

CREATE INDEX IF NOT EXISTS idx_devices_account_status
  ON device_registrations(account_id, status);

DROP TRIGGER IF EXISTS set_updated_at ON device_registrations;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON device_registrations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- RLS
-- ============================================================
ALTER TABLE device_registrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS devices_select ON device_registrations;
DROP POLICY IF EXISTS devices_insert ON device_registrations;
DROP POLICY IF EXISTS devices_update ON device_registrations;
DROP POLICY IF EXISTS devices_delete ON device_registrations;

CREATE POLICY devices_select ON device_registrations FOR SELECT
  USING (is_account_member(account_id));
CREATE POLICY devices_insert ON device_registrations FOR INSERT
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND status = 'pending'
    AND (created_by IS NULL OR created_by = auth.uid())
  );
-- Approval / revocation / health updates are admin decisions. The
-- status transitions themselves are validated server-side.
CREATE POLICY devices_update ON device_registrations FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY devices_delete ON device_registrations FOR DELETE
  USING (is_account_member(account_id, 'admin'));

GRANT SELECT, INSERT, UPDATE, DELETE ON device_registrations TO authenticated;
GRANT ALL ON device_registrations TO service_role;
REVOKE ALL ON device_registrations FROM anon;

COMMENT ON TABLE device_registrations IS
  'LeadFlow hardware connector registry — registration, owner approval, revocation and health for supported devices. No device protocol is implemented by this table.';
COMMENT ON COLUMN device_registrations.device_key_hash IS
  'SHA-256 of the opaque device credential. The plaintext key is shown exactly once at registration and never stored.';
