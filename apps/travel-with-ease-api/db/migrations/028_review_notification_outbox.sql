-- Persist only email addresses from validated staff Access identities.
ALTER TABLE twe.staff_users ADD COLUMN notification_email TEXT
  CHECK (notification_email IS NULL OR (length(notification_email) BETWEEN 3 AND 254 AND notification_email !~ '[[:space:]]'));

CREATE TABLE twe.review_notification_outbox (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  environment TEXT NOT NULL CHECK (environment IN ('development','test','staging','production')),
  record_type TEXT NOT NULL CHECK (record_type IN ('travel_plan','enquiry')),
  record_id UUID NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('review_requested','approved','returned')),
  recipient_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_attempt_at TIMESTAMPTZ,
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  delivery_payload JSONB,
  provider_id TEXT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  FOREIGN KEY (organisation_id,recipient_id) REFERENCES twe.staff_users(organisation_id,id),
  CHECK ((status='processing') = (lease_token IS NOT NULL AND lease_until IS NOT NULL)),
  CHECK (status IN ('pending','processing') OR delivery_payload IS NULL),
  CHECK ((status='sent') = (resolved_at IS NOT NULL))
);
CREATE INDEX review_notification_pending_idx ON twe.review_notification_outbox
  (organisation_id,environment,available_at,created_at) WHERE status IN ('pending','processing');
CREATE INDEX review_notification_retention_idx ON twe.review_notification_outbox
  (organisation_id,environment,resolved_at) WHERE status='sent';

-- Maintenance is restricted to the verified database identity, reconciled sent
-- jobs older than 60 days, and 250 rows per invocation. No runtime DELETE grant.
CREATE FUNCTION twe.prune_review_notifications(p_org UUID, p_environment TEXT, p_dry_run BOOLEAN DEFAULT TRUE)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE affected INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM twe.environment_identity
    WHERE singleton=true AND organisation_id=p_org AND environment=p_environment) THEN
    RAISE EXCEPTION 'Retention identity mismatch';
  END IF;
  IF p_dry_run IS DISTINCT FROM FALSE THEN
    SELECT count(*)::int INTO affected FROM (
      SELECT o.id FROM twe.review_notification_outbox o
      WHERE o.organisation_id=p_org AND o.environment=p_environment AND o.status='sent'
        AND o.resolved_at<now()-interval '60 days'
        AND EXISTS (SELECT 1 FROM twe.communication_messages m
          WHERE m.organisation_id=o.organisation_id AND m.environment=o.environment AND m.provider_id=o.provider_id
            AND m.business_record_type=o.record_type AND m.business_record_id=o.record_id)
      ORDER BY o.resolved_at,o.id LIMIT 250
    ) eligible;
  ELSE
    WITH eligible AS (
      SELECT o.id FROM twe.review_notification_outbox o
      WHERE o.organisation_id=p_org AND o.environment=p_environment AND o.status='sent'
        AND o.resolved_at<now()-interval '60 days'
        AND EXISTS (SELECT 1 FROM twe.communication_messages m
          WHERE m.organisation_id=o.organisation_id AND m.environment=o.environment AND m.provider_id=o.provider_id
            AND m.business_record_type=o.record_type AND m.business_record_id=o.record_id)
      ORDER BY o.resolved_at,o.id LIMIT 250 FOR UPDATE OF o SKIP LOCKED
    )
    DELETE FROM twe.review_notification_outbox o USING eligible e WHERE o.id=e.id;
    GET DIAGNOSTICS affected = ROW_COUNT;
  END IF;
  RETURN affected;
END;
$$;
REVOKE ALL ON FUNCTION twe.prune_review_notifications(UUID,TEXT,BOOLEAN) FROM PUBLIC;
