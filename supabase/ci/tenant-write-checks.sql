BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'owner-a@ci.test'),
  ('b0000000-0000-4000-8000-000000000002', 'owner-b@ci.test'),
  ('c0000000-0000-4000-8000-000000000003', 'viewer-c@ci.test');

DO $$
DECLARE
  v_a UUID;
  v_b UUID;
BEGIN
  SELECT account_id INTO v_a FROM profiles WHERE user_id = 'a0000000-0000-4000-8000-000000000001';
  SELECT account_id INTO v_b FROM profiles WHERE user_id = 'b0000000-0000-4000-8000-000000000002';
  IF v_a IS NULL OR v_b IS NULL THEN
    RAISE EXCEPTION 'signup trigger did not create the two accounts';
  END IF;
  PERFORM set_config('ci.account_a', v_a::text, true);
  PERFORM set_config('ci.account_b', v_b::text, true);

  INSERT INTO contacts (id, user_id, account_id, phone)
  VALUES ('c0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', v_a, '15550000001'),
         ('c0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-000000000002', v_b, '15550000002');
  INSERT INTO conversations (id, user_id, account_id, contact_id)
  VALUES ('d0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', v_a, 'c0000000-0000-4000-8000-00000000000a');
  INSERT INTO messages (id, conversation_id, sender_type, content_text)
  VALUES ('e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'customer', 'original');
  INSERT INTO whatsapp_config (user_id, account_id, phone_number_id, access_token)
  VALUES ('a0000000-0000-4000-8000-000000000001', v_a, '100000000000001', 'enc');
  INSERT INTO pipelines (id, user_id, account_id, name)
  VALUES ('f0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', v_a, 'A pipeline'),
         ('f0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-000000000002', v_b, 'B pipeline');
  INSERT INTO pipeline_stages (id, pipeline_id, name)
  VALUES ('f1000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-00000000000a', 'A stage'),
         ('f1000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-00000000000b', 'B stage');

  ALTER TABLE deals DISABLE TRIGGER deals_enforce_pipeline_account;
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES ('b0000000-0000-4000-8000-000000000002', v_b, 'f0000000-0000-4000-8000-00000000000a',
          'f1000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-00000000000b', 'planted', 999999, 'open');
  ALTER TABLE deals ENABLE TRIGGER deals_enforce_pipeline_account;

  -- A viewer member of account A, used to assert role gating on the
  -- LeadFlow tables (e.g. a viewer must not be able to create a task).
  -- The signup trigger already created a profile for user c (as owner of
  -- its own account); move it into account A as a viewer.
  UPDATE profiles
    SET account_id = v_a, account_role = 'viewer'
    WHERE user_id = 'c0000000-0000-4000-8000-000000000003';
END;
$$;

SELECT set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_count INTEGER;
  v_pipeline JSONB;
BEGIN
  INSERT INTO messages (conversation_id, sender_type, sender_id, content_text)
  VALUES ('d0000000-0000-4000-8000-00000000000a', 'agent', 'a0000000-0000-4000-8000-000000000001', 'own reply');

  BEGIN
    INSERT INTO messages (conversation_id, sender_type, content_text)
    VALUES ('d0000000-0000-4000-8000-00000000000a', 'customer', 'forged');
    RAISE EXCEPTION 'an agent inserted a customer message';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO messages (conversation_id, sender_type, sender_id, content_text)
    VALUES ('d0000000-0000-4000-8000-00000000000a', 'agent', 'b0000000-0000-4000-8000-000000000002', 'impersonated');
    RAISE EXCEPTION 'an agent inserted a message as another user';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE messages SET content_text = 'rewritten' WHERE id = 'e0000000-0000-4000-8000-00000000000a';
    RAISE EXCEPTION 'an agent rewrote a customer message';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    DELETE FROM messages WHERE id = 'e0000000-0000-4000-8000-00000000000a';
    RAISE EXCEPTION 'an agent deleted a customer message';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE whatsapp_config SET mirror_inbound_media = true WHERE account_id = current_setting('ci.account_a')::uuid;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'an admin could not change the media retention setting';
  END IF;

  BEGIN
    UPDATE whatsapp_config SET phone_number_id = '100000000000002' WHERE account_id = current_setting('ci.account_a')::uuid;
    RAISE EXCEPTION 'an admin changed phone_number_id without Meta verification';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO whatsapp_config (user_id, account_id, phone_number_id, access_token)
    VALUES ('a0000000-0000-4000-8000-000000000001', current_setting('ci.account_a')::uuid, '100000000000003', 'x');
    RAISE EXCEPTION 'an admin inserted a whatsapp_config row directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  v_pipeline := public.dashboard_overview(30, 'UTC') -> 'pipeline';
  IF (SELECT (s ->> 'dealCount')::int FROM jsonb_array_elements(v_pipeline -> 'stages') s
      WHERE s ->> 'id' = 'f1000000-0000-4000-8000-00000000000a') <> 0 THEN
    RAISE EXCEPTION 'another account''s deal was counted on this account''s dashboard';
  END IF;
END;
$$;

SELECT set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

DO $$
BEGIN
  BEGIN
    INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
    VALUES ('b0000000-0000-4000-8000-000000000002', current_setting('ci.account_b')::uuid,
            'f0000000-0000-4000-8000-00000000000a', 'f1000000-0000-4000-8000-00000000000a',
            'c0000000-0000-4000-8000-00000000000b', 'cross-tenant', 1, 'open');
    RAISE EXCEPTION 'a deal was created on another account''s pipeline';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES ('b0000000-0000-4000-8000-000000000002', current_setting('ci.account_b')::uuid,
          'f0000000-0000-4000-8000-00000000000b', 'f1000000-0000-4000-8000-00000000000b',
          'c0000000-0000-4000-8000-00000000000b', 'own deal', 1, 'open');

  BEGIN
    UPDATE deals SET stage_id = 'f1000000-0000-4000-8000-00000000000a', pipeline_id = 'f0000000-0000-4000-8000-00000000000a'
    WHERE title = 'own deal';
    RAISE EXCEPTION 'a deal was moved onto another account''s stage';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  RAISE NOTICE 'tenant write checks passed';
END;
$$;

-- ---------------------------------------------------------------------------
-- LeadFlow tables (071-076): cross-account isolation + role gating.
-- Account A's resources must be invisible/immune to account B, and a
-- viewer member of A must be blocked from agent+/admin+ operations.
-- ---------------------------------------------------------------------------

-- As the owner of A, every LeadFlow resource can be created and
-- updated; audit rows can be read by an admin+ member.
SELECT set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

DO $$
DECLARE
  v_a UUID := current_setting('ci.account_a')::uuid;
  v_conn UUID := 'b1a00000-0000-4000-8000-0000000000b1';
  v_evt  UUID := 'b1a00000-0000-4000-8000-0000000000c1';
  v_task UUID := 'b1a00000-0000-4000-8000-0000000000a1';
  v_dev  UUID := 'b1a00000-0000-4000-8000-0000000000d1';
  v_priv UUID := 'b1a00000-0000-4000-8000-0000000000e1';
  v_count INTEGER;
BEGIN
  INSERT INTO tasks (id, account_id, title, created_by)
    VALUES (v_task, v_a, 'A task', 'a0000000-0000-4000-8000-000000000001');
  INSERT INTO integration_connections (id, account_id, name, kind, base_url, auth_type, created_by)
    VALUES (v_conn, v_a, 'A conn', 'rest', 'https://api.example.com', 'none', 'a0000000-0000-4000-8000-000000000001');
  INSERT INTO integration_webhook_events (id, account_id, connection_id, event_key)
    VALUES (v_evt, v_a, v_conn, 'evt-1');
  INSERT INTO device_registrations (id, account_id, device_key_hash, name, kind, status, created_by)
    VALUES (v_dev, v_a, repeat('a', 64), 'A device', 'workstation', 'pending', 'a0000000-0000-4000-8000-000000000001');
  INSERT INTO privacy_requests (id, account_id, kind, requested_by)
    VALUES (v_priv, v_a, 'access', 'a0000000-0000-4000-8000-000000000001');
  INSERT INTO audit_events (account_id, actor_user_id, action)
    VALUES (v_a, 'a0000000-0000-4000-8000-000000000001', 'leadflow.test');

  UPDATE tasks SET status = 'done' WHERE id = v_task;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'owner update of own task affected % rows', v_count; END IF;

  -- admin+ can read the audit trail of their own account.
  SELECT count(*) INTO v_count FROM audit_events WHERE account_id = v_a;
  IF v_count < 1 THEN RAISE EXCEPTION 'owner could not read own account audit trail'; END IF;

  RAISE NOTICE 'leadflow same-account writes passed';
END;
$$;

-- As the owner of B, A's LeadFlow rows must be entirely out of reach.
SELECT set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

DO $$
DECLARE
  v_a UUID := current_setting('ci.account_a')::uuid;
  v_conn UUID := 'b1a00000-0000-4000-8000-0000000000b1';
  v_task UUID := 'b1a00000-0000-4000-8000-0000000000a1';
  v_dev  UUID := 'b1a00000-0000-4000-8000-0000000000d1';
  v_priv UUID := 'b1a00000-0000-4000-8000-0000000000e1';
  v_count INTEGER;
BEGIN
  BEGIN
    INSERT INTO tasks (account_id, title) VALUES (v_a, 'cross-tenant task');
    RAISE EXCEPTION 'cross-account task insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO integration_connections (account_id, name, kind, base_url, auth_type)
      VALUES (v_a, 'x', 'rest', 'https://api.example.com', 'none');
    RAISE EXCEPTION 'cross-account integration insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO device_registrations (account_id, device_key_hash, name, kind, status)
      VALUES (v_a, repeat('a', 64), 'x', 'workstation', 'pending');
    RAISE EXCEPTION 'cross-account device insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO privacy_requests (account_id, kind) VALUES (v_a, 'access');
    RAISE EXCEPTION 'cross-account privacy insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO audit_events (account_id, actor_user_id, action) VALUES (v_a, 'b0000000-0000-4000-8000-000000000002', 'cross');
    RAISE EXCEPTION 'cross-account audit insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- UPDATE / DELETE cross-account must touch 0 rows (USING policy hides the row).
  UPDATE tasks SET status = 'done' WHERE id = v_task;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'cross-account task update affected % rows', v_count; END IF;

  DELETE FROM device_registrations WHERE id = v_dev;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'cross-account device delete affected % rows', v_count; END IF;

  -- SELECT cross-account must return 0 rows across every LeadFlow table.
  SELECT count(*) INTO v_count FROM tasks WHERE account_id = v_a;
  IF v_count <> 0 THEN RAISE EXCEPTION 'cross-account task select returned % rows', v_count; END IF;
  SELECT count(*) INTO v_count FROM integration_connections WHERE account_id = v_a;
  IF v_count <> 0 THEN RAISE EXCEPTION 'cross-account integration select returned % rows', v_count; END IF;
  SELECT count(*) INTO v_count FROM privacy_requests WHERE account_id = v_a;
  IF v_count <> 0 THEN RAISE EXCEPTION 'cross-account privacy select returned % rows', v_count; END IF;
  SELECT count(*) INTO v_count FROM audit_events WHERE account_id = v_a;
  IF v_count <> 0 THEN RAISE EXCEPTION 'cross-account audit select returned % rows', v_count; END IF;

  RAISE NOTICE 'leadflow cross-account checks passed';
END;
$$;

-- As a viewer member of A, agent+/admin+ operations must be denied.
SELECT set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-000000000003","role":"authenticated"}', true);

DO $$
DECLARE
  v_a UUID := current_setting('ci.account_a')::uuid;
BEGIN
  BEGIN
    INSERT INTO tasks (account_id, title) VALUES (v_a, 'viewer task');
    RAISE EXCEPTION 'viewer inserted a task (agent+ required)';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO integration_connections (account_id, name, kind, base_url, auth_type)
      VALUES (v_a, 'x', 'rest', 'https://api.example.com', 'none');
    RAISE EXCEPTION 'viewer created an integration (admin+ required)';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  RAISE NOTICE 'leadflow role-gating checks passed';
END;
$$;

ROLLBACK;
