-- Trip lifecycle and closeout (approved 31 Dec 2026). A trip's lifecycle
-- (planning, upcoming, in progress, awaiting closeout, completed, cancelled,
-- archived) is derived from dates and these columns; the document status and
-- its CHECK are unchanged. Completion never moves the feedback schedule, the
-- travel pack link expiry or the 12-month retention clock, which all read
-- end_date only.
--
-- Additive: every new column is nullable, existing rows are open trips, and the
-- previous release never reads or writes these columns or tables. Two
-- retention functions are redefined (CREATE OR REPLACE) so the new free text is
-- removed with the rest of a plan's personal details; their behaviour for
-- existing data is unchanged.
--
-- Rollback: code first; the previous release ignores the columns and tables,
-- so they can stay. Restoring the 047 definitions of the two functions would
-- leave completion notes and reasons in place after anonymisation, so keep
-- these definitions while any such text exists.

ALTER TABLE twe.travel_plans
  ADD COLUMN completed_at TIMESTAMPTZ,
  ADD COLUMN completed_by UUID,
  ADD COLUMN completion_method TEXT CHECK (completion_method IN ('manual', 'auto')),
  ADD COLUMN completion_note TEXT CHECK (completion_note IS NULL OR length(completion_note) BETWEEN 1 AND 1000),
  ADD COLUMN cancellation_reason TEXT CHECK (cancellation_reason IS NULL OR length(cancellation_reason) BETWEEN 1 AND 500),
  -- Set when an Owner reopens a trip, so automatic completion waits.
  ADD COLUMN auto_complete_not_before TIMESTAMPTZ,
  ADD CONSTRAINT travel_plans_completed_by_fk FOREIGN KEY (organisation_id, completed_by) REFERENCES twe.staff_users(organisation_id, id),
  ADD CONSTRAINT travel_plans_completion_pair CHECK ((completed_at IS NULL) = (completion_method IS NULL)),
  -- A person completes manually; nobody is recorded for an automatic completion.
  ADD CONSTRAINT travel_plans_completion_actor CHECK (
    (completion_method IS NULL AND completed_by IS NULL)
    OR (completion_method = 'manual' AND completed_by IS NOT NULL)
    OR (completion_method = 'auto' AND completed_by IS NULL)),
  ADD CONSTRAINT travel_plans_completion_note_scope CHECK (completion_note IS NULL OR completed_at IS NOT NULL),
  ADD CONSTRAINT travel_plans_completed_or_cancelled CHECK (completed_at IS NULL OR cancelled_at IS NULL),
  ADD CONSTRAINT travel_plans_cancellation_reason_scope CHECK (cancellation_reason IS NULL OR cancelled_at IS NOT NULL);

-- Open trips by end date, for the closeout list and the daily automatic run.
CREATE INDEX travel_plans_open_trip_idx ON twe.travel_plans (organisation_id, end_date)
  WHERE completed_at IS NULL AND cancelled_at IS NULL AND archived_at IS NULL;

-- Completion, reopening, cancellation and restoring, with the reasons and the
-- checklist items an Owner overrode. Append-only; audit records keep only the
-- reference, so the words live here. An automatic completion has no actor.
CREATE TABLE twe.travel_plan_closeout_events (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('trip_completed', 'trip_reopened', 'trip_cancelled', 'trip_restored')),
  method TEXT NOT NULL CHECK (method IN ('manual', 'auto')),
  actor_id UUID,
  reason TEXT CHECK (reason IS NULL OR length(reason) BETWEEN 1 AND 500),
  note TEXT CHECK (note IS NULL OR length(note) BETWEEN 1 AND 1000),
  -- [{ "item": "credit", "reason": "..." }], validated by the API.
  overrides JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(overrides) = 'array' AND jsonb_array_length(overrides) <= 10),
  idempotency_key UUID,
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, plan_id, idempotency_key),
  FOREIGN KEY (organisation_id, plan_id) REFERENCES twe.travel_plans(organisation_id, id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES twe.staff_users(organisation_id, id),
  CHECK ((method = 'auto') = (actor_id IS NULL)),
  CHECK (method = 'manual' OR (event = 'trip_completed' AND idempotency_key IS NULL AND jsonb_array_length(overrides) = 0)),
  CHECK (method = 'auto' OR idempotency_key IS NOT NULL),
  CHECK (event NOT IN ('trip_reopened', 'trip_cancelled', 'trip_restored') OR reason IS NOT NULL)
);
CREATE INDEX travel_plan_closeout_events_plan_idx ON twe.travel_plan_closeout_events (organisation_id, plan_id, created_at);
CREATE TRIGGER immutable_travel_plan_closeout_events BEFORE UPDATE OR DELETE ON twe.travel_plan_closeout_events
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();

-- How long after a trip ends it completes automatically when nothing blocks
-- it. Owner-editable per environment, like the feedback settings. Whether the
-- daily run writes anything is decided by TWE_TRIP_AUTOCOMPLETE_ENABLED.
CREATE TABLE twe.trip_closeout_settings (
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  environment TEXT NOT NULL CHECK (environment IN ('development', 'test', 'staging', 'production')),
  auto_complete_days INTEGER NOT NULL DEFAULT 14 CHECK (auto_complete_days BETWEEN 1 AND 90),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, environment),
  FOREIGN KEY (organisation_id, updated_by) REFERENCES twe.staff_users(organisation_id, id)
);

-- History stays append-only. Retention may now also redact closeout events.
CREATE OR REPLACE FUNCTION twe.reject_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('twe.retention', true) = 'on'
    AND current_user = (SELECT r.rolname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_roles r ON r.oid = c.relowner WHERE c.oid = TG_RELID) THEN
    IF TG_OP = 'UPDATE' AND TG_TABLE_NAME IN ('enquiry_revisions', 'questionnaire_submissions', 'travel_plan_revisions',
      'proposal_participants', 'proposal_participant_decisions', 'communication_delivery_events', 'travel_plan_closeout_events') THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'audit_records' THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'Historical records are append-only';
END;
$$;

-- As in 047, plus the completion note, the cancellation reason and the words
-- in closeout events. The events themselves (what happened and when) remain.
CREATE OR REPLACE FUNCTION twe.retention_redact_plan(p_org UUID, p_plan UUID) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE requests UUID[]; source UUID;
BEGIN
  PERFORM set_config('twe.retention', 'on', true);
  UPDATE twe.travel_plans SET title = 'Anonymised trip', completion_note = NULL, cancellation_reason = NULL, anonymised_at = now(), updated_at = now()
  WHERE organisation_id = p_org AND id = p_plan RETURNING source_enquiry_id INTO source;
  UPDATE twe.travel_plan_revisions SET body = '{"anonymised":true}'::jsonb
  WHERE organisation_id = p_org AND plan_id = p_plan AND body <> '{"anonymised":true}'::jsonb;
  UPDATE twe.travel_plan_closeout_events SET
    reason = CASE WHEN reason IS NULL THEN NULL ELSE 'Removed' END,
    note = NULL,
    overrides = coalesce((SELECT jsonb_agg(jsonb_build_object('item', o->>'item', 'reason', 'Removed'))
      FROM jsonb_array_elements(overrides) o), '[]'::jsonb)
  WHERE organisation_id = p_org AND plan_id = p_plan
    AND ((reason IS NOT NULL AND reason <> 'Removed') OR note IS NOT NULL OR jsonb_array_length(overrides) > 0);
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
REVOKE ALL ON FUNCTION twe.retention_redact_plan(UUID, UUID) FROM PUBLIC;
