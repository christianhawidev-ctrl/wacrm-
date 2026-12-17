-- ============================================================
-- 071_leadflow_tasks.sql — Tasks & reminders (LeadFlow universal CRM)
--
-- Cross-cutting to-do items any industry needs: follow-ups,
-- reminders, internal actions. Optionally linked to a contact or a
-- deal (same-account only — enforced by trigger), optionally
-- assigned to a member of the account (also enforced).
--
-- Authorisation model (mirrors the contacts/notes shape from 017):
--   viewer+  read
--   agent+   create / update (their own + anything they can see)
--   admin+   delete anything; agent may delete a task they created
--
-- Assignee integrity: `assignee_id` must be a user with a profile in
-- the same account. Checked in the INSERT/UPDATE policies AND in a
-- trigger (defence in depth — the trigger also re-checks contact /
-- deal tenancy, which policies cannot express as a correlated FK).
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  title TEXT NOT NULL
    CHECK (char_length(title) BETWEEN 1 AND 200),
  description TEXT
    CHECK (description IS NULL OR char_length(description) <= 4000),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'done')),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  -- Reminder / follow-up moment. NULL = untimed task.
  due_at TIMESTAMPTZ,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES deals(id) ON DELETE SET NULL,
  assignee_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_account_status
  ON tasks(account_id, status);

-- "What's due" is the hot query for the reminders list.
CREATE INDEX IF NOT EXISTS idx_tasks_account_due
  ON tasks(account_id, due_at)
  WHERE due_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_account_assignee
  ON tasks(account_id, assignee_id)
  WHERE assignee_id IS NOT NULL;

-- ============================================================
-- Tenancy trigger — contact / deal references must resolve inside
-- the same account, and the assignee must be a member of it.
-- Runs as the invoking role; RLS on profiles/contacts/deals means a
-- cross-account reference simply isn't visible, so the EXISTS check
-- fails and the write is rejected.
-- ============================================================
CREATE OR REPLACE FUNCTION enforce_task_refs()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM contacts c
    WHERE c.id = NEW.contact_id AND c.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'task contact belongs to another account'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.deal_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM deals d
    WHERE d.id = NEW.deal_id AND d.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'task deal belongs to another account'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.assignee_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM profiles p
    WHERE p.user_id = NEW.assignee_id
      AND p.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'task assignee is not a member of this account'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_task_refs ON tasks;
CREATE TRIGGER enforce_task_refs
  BEFORE INSERT OR UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION enforce_task_refs();

DROP TRIGGER IF EXISTS set_updated_at ON tasks;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- RLS
-- ============================================================
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tasks_select ON tasks;
DROP POLICY IF EXISTS tasks_insert ON tasks;
DROP POLICY IF EXISTS tasks_update ON tasks;
DROP POLICY IF EXISTS tasks_delete ON tasks;

CREATE POLICY tasks_select ON tasks FOR SELECT
  USING (is_account_member(account_id));

CREATE POLICY tasks_insert ON tasks FOR INSERT
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND (created_by IS NULL OR created_by = auth.uid())
    AND (assignee_id IS NULL OR EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.user_id = assignee_id AND p.account_id = tasks.account_id
    ))
  );

CREATE POLICY tasks_update ON tasks FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND (assignee_id IS NULL OR EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.user_id = assignee_id AND p.account_id = tasks.account_id
    ))
  );

-- Agents may delete tasks they created; admins may delete any.
CREATE POLICY tasks_delete ON tasks FOR DELETE
  USING (
    is_account_member(account_id, 'admin')
    OR (created_by IS NOT NULL AND created_by = auth.uid())
  );

-- ============================================================
-- Grants — explicit (064's default privileges also cover tables
-- created after it, but staying self-contained keeps replays on
-- projects without default privileges working). anon gets nothing.
-- ============================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON tasks TO authenticated;
GRANT ALL ON tasks TO service_role;
REVOKE ALL ON tasks FROM anon;

COMMENT ON TABLE tasks IS
  'LeadFlow tasks & reminders — account-scoped, optionally linked to a contact/deal and assigned to a member.';
