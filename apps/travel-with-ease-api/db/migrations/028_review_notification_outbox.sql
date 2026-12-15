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
