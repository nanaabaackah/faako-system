-- Data retention (approved 25 Dec 2026). Additive: new nullable columns, an
-- owner-only exception to the append-only guard, and SECURITY DEFINER
-- functions that anonymise personal details in place. Nothing runs here; the
-- notification worker calls the functions, counting only until the
-- environment's TWE_RETENTION_ENABLED flag is set.
--
-- Periods: unsuccessful enquiries 90 days after closing; travel plans 12
-- months after the trip ends; staging test records 60 days after creation;
-- security audit events 12 months; expired staff sessions 7 days.
-- Payments and fee terms are financial records and are never touched.
--
-- Rollback: the columns and functions can be dropped and
-- twe.reject_history_mutation restored from 001_foundation.sql. Anonymised
-- values cannot be restored except from a backup taken before the run.

ALTER TABLE twe.enquiries
  ADD COLUMN closed_at TIMESTAMPTZ,
  ADD COLUMN anonymised_at TIMESTAMPTZ,
  ADD COLUMN retention_hold_reason TEXT CHECK (retention_hold_reason IS NULL OR length(retention_hold_reason) BETWEEN 1 AND 500),
  ADD COLUMN retention_hold_by UUID,
  ADD COLUMN retention_hold_at TIMESTAMPTZ,
  ADD CONSTRAINT enquiries_retention_hold_by_fk FOREIGN KEY (organisation_id, retention_hold_by) REFERENCES twe.staff_users(organisation_id, id),
  ADD CONSTRAINT enquiries_retention_hold_complete CHECK (
    (retention_hold_reason IS NULL) = (retention_hold_by IS NULL) AND (retention_hold_by IS NULL) = (retention_hold_at IS NULL));

-- The closing time is the start of the 90-day period. Existing closed
-- enquiries start from their last update, the closest recorded time.
UPDATE twe.enquiries SET closed_at = updated_at WHERE status = 'closed';
CREATE FUNCTION twe.track_enquiry_closed_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'closed' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'closed') THEN
    NEW.closed_at := now();
  ELSIF NEW.status <> 'closed' THEN
    NEW.closed_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER enquiry_closed_at BEFORE INSERT OR UPDATE OF status ON twe.enquiries
  FOR EACH ROW EXECUTE FUNCTION twe.track_enquiry_closed_at();

ALTER TABLE twe.travel_plans
  ADD COLUMN anonymised_at TIMESTAMPTZ,
  ADD COLUMN retention_hold_reason TEXT CHECK (retention_hold_reason IS NULL OR length(retention_hold_reason) BETWEEN 1 AND 500),
  ADD COLUMN retention_hold_by UUID,
  ADD COLUMN retention_hold_at TIMESTAMPTZ,
  ADD CONSTRAINT travel_plans_retention_hold_by_fk FOREIGN KEY (organisation_id, retention_hold_by) REFERENCES twe.staff_users(organisation_id, id),
  ADD CONSTRAINT travel_plans_retention_hold_complete CHECK (
    (retention_hold_reason IS NULL) = (retention_hold_by IS NULL) AND (retention_hold_by IS NULL) = (retention_hold_at IS NULL));

ALTER TABLE twe.feedback_requests ADD COLUMN anonymised_at TIMESTAMPTZ;

CREATE INDEX enquiries_retention_idx ON twe.enquiries (organisation_id, closed_at, created_at) WHERE anonymised_at IS NULL;
CREATE INDEX travel_plans_retention_idx ON twe.travel_plans (organisation_id, end_date, created_at) WHERE anonymised_at IS NULL;
CREATE INDEX feedback_requests_retention_idx ON twe.feedback_requests (organisation_id, environment, trip_end_date) WHERE plan_id IS NULL AND anonymised_at IS NULL;
CREATE INDEX audit_records_retention_idx ON twe.audit_records (organisation_id, created_at);

-- History stays append-only. The one exception is a retention function
-- running as the table owner with twe.retention set for its transaction:
-- the runtime role can set the flag but can never become the owner.
CREATE OR REPLACE FUNCTION twe.reject_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('twe.retention', true) = 'on'
    AND current_user = (SELECT r.rolname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_roles r ON r.oid = c.relowner WHERE c.oid = TG_RELID) THEN
    IF TG_OP = 'UPDATE' AND TG_TABLE_NAME IN ('enquiry_revisions', 'questionnaire_submissions', 'travel_plan_revisions',
      'proposal_participants', 'proposal_participant_decisions', 'communication_delivery_events') THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'audit_records' THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'Historical records are append-only';
END;
$$;

CREATE FUNCTION twe.retention_identity(p_org UUID, p_environment TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM twe.environment_identity
    WHERE singleton = true AND organisation_id = p_org AND environment = p_environment) THEN
    RAISE EXCEPTION 'Retention identity mismatch';
  END IF;
END;
$$;

-- Email history keeps the template, status and dates; the address, name,
-- subject (which can contain a first name) and provider details go.
CREATE FUNCTION twe.retention_redact_messages(p_org UUID, p_type TEXT, p_ids UUID[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE twe.communication_delivery_events e SET details = '{}'::jsonb
  FROM twe.communication_messages m
  WHERE m.organisation_id = p_org AND m.business_record_type = p_type AND m.business_record_id = ANY(p_ids)
    AND e.organisation_id = m.organisation_id AND e.message_id = m.id AND e.details <> '{}'::jsonb;
  UPDATE twe.communication_messages SET recipient_email = 'removed-' || substr(id::text, 1, 8) || '@anonymised.invalid',
    recipient_name = NULL, subject = 'Removed', metadata = '{}'::jsonb, last_error_detail = NULL, updated_at = now()
  WHERE organisation_id = p_org AND business_record_type = p_type AND business_record_id = ANY(p_ids)
    AND recipient_email NOT LIKE '%@anonymised.invalid';
END;
$$;

-- Feedback keeps the rating and dates. A review the traveller agreed to
-- share that is on the website stays there; everything else is removed.
CREATE FUNCTION twe.retention_redact_feedback(p_org UUID, p_ids UUID[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE twe.feedback_responses x SET private_note = NULL, private_note_purged_at = COALESCE(x.private_note_purged_at, now()),
    review = CASE WHEN x.id = live.published_response_id THEN x.review ELSE NULL END,
    publish_consent = CASE WHEN x.id = live.published_response_id THEN x.publish_consent ELSE false END
  FROM twe.feedback_requests r
  LEFT JOIN twe.review_publications live ON live.organisation_id = r.organisation_id AND live.request_id = r.id AND live.live
  WHERE r.organisation_id = p_org AND r.id = ANY(p_ids) AND x.organisation_id = r.organisation_id AND x.request_id = r.id;
  UPDATE twe.feedback_followups SET note = CASE WHEN status = 'note' THEN 'Removed' ELSE NULL END
  WHERE organisation_id = p_org AND request_id = ANY(p_ids) AND note IS NOT NULL AND note <> 'Removed';
  UPDATE twe.feedback_requests SET recipient_email = 'removed-' || substr(id::text, 1, 8) || '@anonymised.invalid',
    recipient_name = 'Removed', trip_label = 'Anonymised trip', anonymised_at = now()
  WHERE organisation_id = p_org AND id = ANY(p_ids) AND anonymised_at IS NULL;
  PERFORM twe.retention_redact_messages(p_org, 'feedback', p_ids);
END;
$$;

CREATE FUNCTION twe.retention_redact_enquiry(p_org UUID, p_enquiry UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE assignments UUID[]; requests UUID[];
BEGIN
  PERFORM set_config('twe.retention', 'on', true);
  -- Non-personal fields stay so enquiry reports by destination and service
  -- still add up; names, contact details, answers and notes go.
  UPDATE twe.enquiries SET contact = '{"name":"Removed"}'::jsonb, details = jsonb_strip_nulls(jsonb_build_object('anonymised', true,
    'destination', COALESCE(details->'answers'->'541981576', details->'answers'->'300000010', details->'destination'),
    'entryType', details->'entryType', 'selectedServiceId', details->'selectedServiceId', 'selectedServiceTitle', details->'selectedServiceTitle',
    'initialServiceTitle', details->'initialServiceTitle', 'selectedPackageId', details->'selectedPackageId', 'selectedPackageTitle', details->'selectedPackageTitle')),
    anonymised_at = now(), updated_at = now()
  WHERE organisation_id = p_org AND id = p_enquiry;
  UPDATE twe.enquiry_revisions SET contact = '{"name":"Removed"}'::jsonb, details = jsonb_strip_nulls(jsonb_build_object('anonymised', true,
    'destination', COALESCE(details->'answers'->'541981576', details->'answers'->'300000010', details->'destination'),
    'entryType', details->'entryType', 'selectedServiceId', details->'selectedServiceId', 'selectedServiceTitle', details->'selectedServiceTitle',
    'initialServiceTitle', details->'initialServiceTitle', 'selectedPackageId', details->'selectedPackageId', 'selectedPackageTitle', details->'selectedPackageTitle')),
    reason = CASE WHEN reason IS NULL THEN NULL ELSE 'Removed' END
  WHERE organisation_id = p_org AND enquiry_id = p_enquiry;
  UPDATE twe.enquiry_correction_requests SET changes = '{}'::jsonb, reason = 'Removed'
  WHERE organisation_id = p_org AND enquiry_id = p_enquiry;
  SELECT coalesce(array_agg(id), '{}') INTO assignments FROM twe.questionnaire_assignments
  WHERE organisation_id = p_org AND enquiry_id = p_enquiry;
  UPDATE twe.questionnaire_submissions SET body = '{"anonymised":true}'::jsonb,
    reason = CASE WHEN reason IS NULL THEN NULL ELSE 'Removed' END
  WHERE organisation_id = p_org AND assignment_id = ANY(assignments);
  PERFORM twe.retention_redact_messages(p_org, 'enquiry', ARRAY[p_enquiry]);
  PERFORM twe.retention_redact_messages(p_org, 'questionnaire', assignments);
  SELECT coalesce(array_agg(id), '{}') INTO requests FROM twe.feedback_requests
  WHERE organisation_id = p_org AND enquiry_id = p_enquiry AND plan_id IS NULL;
  PERFORM twe.retention_redact_feedback(p_org, requests);
  INSERT INTO twe.audit_records (id, organisation_id, actor_id, action, record_id, request_id)
  VALUES (gen_random_uuid(), p_org, NULL, 'retention.enquiry_anonymised', p_enquiry, 'retention');
END;
$$;

-- The plan keeps its reference, destination, dates, status, totals and
-- payments. Traveller names, emails, decisions' comments and the plan
-- contents (which name the travellers) are removed.
CREATE FUNCTION twe.retention_redact_plan(p_org UUID, p_plan UUID) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE requests UUID[]; source UUID;
BEGIN
  PERFORM set_config('twe.retention', 'on', true);
  UPDATE twe.travel_plans SET title = 'Anonymised trip', anonymised_at = now(), updated_at = now()
  WHERE organisation_id = p_org AND id = p_plan RETURNING source_enquiry_id INTO source;
  UPDATE twe.travel_plan_revisions SET body = '{"anonymised":true}'::jsonb
  WHERE organisation_id = p_org AND plan_id = p_plan AND body <> '{"anonymised":true}'::jsonb;
  UPDATE twe.proposal_participants SET email = 'removed-' || substr(id::text, 1, 8) || '@anonymised.invalid', name = 'Removed'
  WHERE organisation_id = p_org AND plan_id = p_plan AND name <> 'Removed';
  UPDATE twe.proposal_participant_decisions SET comment = NULL
  WHERE organisation_id = p_org AND plan_id = p_plan AND comment IS NOT NULL;
  UPDATE twe.proposal_shares SET recipient_email = 'removed-' || substr(id::text, 1, 8) || '@anonymised.invalid', recipient_name = NULL
  WHERE organisation_id = p_org AND plan_id = p_plan;
  UPDATE twe.travel_pack_shares SET recipient_email = 'removed-' || substr(id::text, 1, 8) || '@anonymised.invalid', recipient_name = 'Removed'
  WHERE organisation_id = p_org AND plan_id = p_plan;
  PERFORM twe.retention_redact_messages(p_org, 'travel_plan', ARRAY[p_plan]);
  SELECT coalesce(array_agg(id), '{}') INTO requests FROM twe.feedback_requests WHERE organisation_id = p_org AND plan_id = p_plan;
  PERFORM twe.retention_redact_feedback(p_org, requests);
  INSERT INTO twe.audit_records (id, organisation_id, actor_id, action, record_id, request_id)
  VALUES (gen_random_uuid(), p_org, NULL, 'retention.travel_plan_anonymised', p_plan, 'retention');
  RETURN source;
END;
$$;

-- Eligibility is decided here, not by the caller, so a hold or an early
-- date always wins. Returns true only when something was anonymised.
CREATE FUNCTION twe.retention_anonymise_enquiry(p_org UUID, p_environment TEXT, p_enquiry UUID, p_reason TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE e twe.enquiries%ROWTYPE; plan UUID;
BEGIN
  PERFORM twe.retention_identity(p_org, p_environment);
  SELECT * INTO e FROM twe.enquiries WHERE organisation_id = p_org AND id = p_enquiry FOR UPDATE;
  IF NOT FOUND OR e.anonymised_at IS NOT NULL OR e.retention_hold_at IS NOT NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM twe.travel_plans p WHERE p.organisation_id = p_org AND p.source_enquiry_id = p_enquiry AND p.retention_hold_at IS NOT NULL) THEN
    RETURN false;
  END IF;
  IF p_reason = 'unsuccessful_enquiry' THEN
    IF e.status <> 'closed' OR e.closed_at IS NULL OR e.closed_at > now() - interval '90 days' THEN RETURN false; END IF;
    -- A plan that was accepted or became a travel pack makes the enquiry a
    -- trip: it waits for the plan's 12 months instead.
    IF EXISTS (SELECT 1 FROM twe.travel_plans p WHERE p.organisation_id = p_org AND p.source_enquiry_id = p_enquiry
      AND (p.stage = 'pack' OR p.status = 'accepted')) THEN RETURN false; END IF;
  ELSIF p_reason = 'staging_test_data' THEN
    IF p_environment <> 'staging' OR e.created_at > now() - interval '60 days' THEN RETURN false; END IF;
  ELSE
    RAISE EXCEPTION 'Unknown retention reason';
  END IF;
  -- Proposals from an unsuccessful enquiry hold the same personal details.
  FOR plan IN SELECT id FROM twe.travel_plans WHERE organisation_id = p_org AND source_enquiry_id = p_enquiry AND anonymised_at IS NULL FOR UPDATE LOOP
    PERFORM twe.retention_redact_plan(p_org, plan);
  END LOOP;
  PERFORM twe.retention_redact_enquiry(p_org, p_enquiry);
  RETURN true;
END;
$$;

CREATE FUNCTION twe.retention_anonymise_plan(p_org UUID, p_environment TEXT, p_plan UUID, p_reason TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE p twe.travel_plans%ROWTYPE; source UUID;
BEGIN
  PERFORM twe.retention_identity(p_org, p_environment);
  SELECT * INTO p FROM twe.travel_plans WHERE organisation_id = p_org AND id = p_plan FOR UPDATE;
  IF NOT FOUND OR p.anonymised_at IS NOT NULL OR p.retention_hold_at IS NOT NULL THEN RETURN false; END IF;
  IF p.source_enquiry_id IS NOT NULL AND EXISTS (SELECT 1 FROM twe.enquiries WHERE organisation_id = p_org AND id = p.source_enquiry_id AND retention_hold_at IS NOT NULL) THEN
    RETURN false;
  END IF;
  IF p_reason = 'completed_trip' THEN
    IF p.end_date >= (now() AT TIME ZONE 'UTC')::date - interval '12 months' THEN RETURN false; END IF;
  ELSIF p_reason = 'staging_test_data' THEN
    IF p_environment <> 'staging' OR p.created_at > now() - interval '60 days' THEN RETURN false; END IF;
  ELSE
    RAISE EXCEPTION 'Unknown retention reason';
  END IF;
  source := twe.retention_redact_plan(p_org, p_plan);
  -- The source enquiry follows once none of its plans still need it.
  IF source IS NOT NULL AND NOT EXISTS (SELECT 1 FROM twe.travel_plans WHERE organisation_id = p_org AND source_enquiry_id = source AND anonymised_at IS NULL)
    AND EXISTS (SELECT 1 FROM twe.enquiries WHERE organisation_id = p_org AND id = source AND anonymised_at IS NULL AND retention_hold_at IS NULL) THEN
    PERFORM twe.retention_redact_enquiry(p_org, source);
  END IF;
  RETURN true;
END;
$$;

CREATE FUNCTION twe.retention_anonymise_feedback(p_org UUID, p_environment TEXT, p_request UUID, p_reason TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE r twe.feedback_requests%ROWTYPE;
BEGIN
  PERFORM twe.retention_identity(p_org, p_environment);
  SELECT * INTO r FROM twe.feedback_requests WHERE organisation_id = p_org AND id = p_request AND environment = p_environment FOR UPDATE;
  -- Feedback for a travel plan follows the plan.
  IF NOT FOUND OR r.anonymised_at IS NOT NULL OR r.plan_id IS NOT NULL THEN RETURN false; END IF;
  IF r.enquiry_id IS NOT NULL AND EXISTS (SELECT 1 FROM twe.enquiries WHERE organisation_id = p_org AND id = r.enquiry_id AND retention_hold_at IS NOT NULL) THEN
    RETURN false;
  END IF;
  IF p_reason = 'completed_trip' THEN
    IF r.trip_end_date >= (now() AT TIME ZONE 'UTC')::date - interval '12 months' THEN RETURN false; END IF;
  ELSIF p_reason = 'staging_test_data' THEN
    IF p_environment <> 'staging' OR r.created_at > now() - interval '60 days' THEN RETURN false; END IF;
  ELSE
    RAISE EXCEPTION 'Unknown retention reason';
  END IF;
  PERFORM twe.retention_redact_feedback(p_org, ARRAY[p_request]);
  RETURN true;
END;
$$;

-- Security events: sign-ins, sessions, access changes and client link use.
-- Approvals, sending, payments and publishing stay as business evidence.
CREATE FUNCTION twe.retention_security_audit(p_org UUID, p_environment TEXT, p_dry_run BOOLEAN, p_limit INTEGER) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE affected INTEGER;
BEGIN
  PERFORM twe.retention_identity(p_org, p_environment);
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN RAISE EXCEPTION 'Invalid retention batch'; END IF;
  IF p_dry_run IS DISTINCT FROM false THEN
    SELECT count(*)::int INTO affected FROM twe.audit_records
    WHERE organisation_id = p_org AND created_at < now() - interval '12 months'
      AND (action LIKE 'auth.%' OR action LIKE 'support.%' OR action LIKE 'invitation.%' OR action LIKE 'staff.invitation%'
        OR action IN ('staff.activated', 'staff.activation_denied', 'staff.sessions_revoked', 'staff.role_changed', 'staff.revoke', 'staff.revoked',
          'travel_plan.pack_document_downloaded')
        OR action LIKE 'travel_plan.proposal_link_%' OR action LIKE 'travel_plan.pack_link_%');
    RETURN affected;
  END IF;
  PERFORM set_config('twe.retention', 'on', true);
  WITH eligible AS (
    SELECT id FROM twe.audit_records
    WHERE organisation_id = p_org AND created_at < now() - interval '12 months'
      AND (action LIKE 'auth.%' OR action LIKE 'support.%' OR action LIKE 'invitation.%' OR action LIKE 'staff.invitation%'
        OR action IN ('staff.activated', 'staff.activation_denied', 'staff.sessions_revoked', 'staff.role_changed', 'staff.revoke', 'staff.revoked',
          'travel_plan.pack_document_downloaded')
        OR action LIKE 'travel_plan.proposal_link_%' OR action LIKE 'travel_plan.pack_link_%')
    ORDER BY created_at, id LIMIT p_limit
  )
  DELETE FROM twe.audit_records a USING eligible WHERE a.id = eligible.id;
  GET DIAGNOSTICS affected = ROW_COUNT;
  PERFORM set_config('twe.retention', 'off', true);
  RETURN affected;
END;
$$;

CREATE FUNCTION twe.retention_staff_sessions(p_org UUID, p_environment TEXT, p_dry_run BOOLEAN, p_limit INTEGER) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE affected INTEGER;
BEGIN
  PERFORM twe.retention_identity(p_org, p_environment);
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN RAISE EXCEPTION 'Invalid retention batch'; END IF;
  IF p_dry_run IS DISTINCT FROM false THEN
    SELECT count(*)::int INTO affected FROM twe.staff_sessions
    WHERE organisation_id = p_org AND (expires_at < now() - interval '7 days' OR revoked_at < now() - interval '7 days');
    RETURN affected;
  END IF;
  WITH eligible AS (
    SELECT token_hash FROM twe.staff_sessions
    WHERE organisation_id = p_org AND (expires_at < now() - interval '7 days' OR revoked_at < now() - interval '7 days')
    LIMIT p_limit
  )
  DELETE FROM twe.staff_sessions s USING eligible WHERE s.token_hash = eligible.token_hash;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

-- Only the four entry points are callable. The redaction helpers stay
-- private so nothing can anonymise a record without the eligibility checks.
REVOKE ALL ON FUNCTION twe.retention_identity(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION twe.retention_redact_messages(UUID, TEXT, UUID[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION twe.retention_redact_feedback(UUID, UUID[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION twe.retention_redact_enquiry(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION twe.retention_redact_plan(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION twe.retention_anonymise_enquiry(UUID, TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION twe.retention_anonymise_plan(UUID, TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION twe.retention_anonymise_feedback(UUID, TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION twe.retention_security_audit(UUID, TEXT, BOOLEAN, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION twe.retention_staff_sessions(UUID, TEXT, BOOLEAN, INTEGER) FROM PUBLIC;
