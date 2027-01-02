-- Delivery events Resend sent for an email we have no record of (1.1.3).
-- The webhook asks Resend to retry for the first 15 minutes after an event,
-- which covers the worker saving the provider's email ID. After that it
-- acknowledges the event and keeps this row, so retries stop and the alert
-- check can count them. No addresses, subjects or message content.
--
-- Additive: one new table; the previous release never reads it.
-- Rollback: code first; the table can stay.
CREATE TABLE twe.webhook_unrecorded_events (
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  environment TEXT NOT NULL CHECK (environment IN ('development', 'test', 'staging', 'production')),
  provider TEXT NOT NULL CHECK (provider IN ('resend')),
  provider_event_id TEXT NOT NULL CHECK (length(provider_event_id) BETWEEN 1 AND 200),
  provider_message_id TEXT NOT NULL CHECK (length(provider_message_id) BETWEEN 1 AND 200),
  event_type TEXT NOT NULL CHECK (length(event_type) BETWEEN 1 AND 120),
  event_created_at TIMESTAMPTZ NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts >= 1),
  acknowledged_at TIMESTAMPTZ,
  PRIMARY KEY (organisation_id, environment, provider, provider_event_id),
  CHECK (last_seen_at >= first_seen_at),
  CHECK (acknowledged_at IS NULL OR acknowledged_at >= first_seen_at)
);
CREATE INDEX webhook_unrecorded_events_recent_idx
  ON twe.webhook_unrecorded_events (organisation_id, environment, acknowledged_at DESC);
