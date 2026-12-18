-- ============================================================
-- 076_leadflow_business_profile.sql — international business
-- configuration
--
-- Country, timezone, industry and size live on `accounts` so every
-- module (currency defaults, date/time rendering, reporting
-- cut-offs, privacy jurisdiction hints) can read them from the
-- account row it already loads. Nothing here encodes one country's
-- regulatory settings — jurisdictions are configuration, not code
-- (see docs/leadflow/privacy.md).
--
-- Column checks are deliberately permissive:
--   * country    — ISO-3166-1 alpha-2, optional (unset = not yet
--                  configured; UI prompts the owner).
--   * timezone   — IANA zone name, validated against
--                  Intl.supportedValuesOf('timeZone') in the API,
--                  so the CHECK only bounds length.
--   * industry   — free text; businesses self-describe.
--   * business_size — coarse band for reporting only.
--
-- Age / date of birth is intentionally NOT collected anywhere —
-- personal information is only gathered where justified.
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS country TEXT
    CHECK (country IS NULL OR country ~ '^[A-Z]{2}$');

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS timezone TEXT
    CHECK (timezone IS NULL OR (char_length(timezone) BETWEEN 1 AND 64));

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS industry TEXT
    CHECK (industry IS NULL OR char_length(industry) <= 80);

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS business_size TEXT
    CHECK (business_size IS NULL
           OR business_size IN ('solo', 'small', 'medium', 'enterprise'));

COMMENT ON COLUMN accounts.country IS
  'ISO-3166-1 alpha-2 country code of the business location (optional).';
COMMENT ON COLUMN accounts.timezone IS
  'IANA timezone (e.g. Africa/Nairobi) used for due dates, reports and schedules.';
COMMENT ON COLUMN accounts.industry IS
  'Self-described industry — drives starter templates only, not regulation.';
COMMENT ON COLUMN accounts.business_size IS
  'Coarse size band (solo/small/medium/enterprise) for reporting.';
