-- Final pack access has a trip-based lifetime. Do not alter historical
-- proposal grants or copy approved itinerary bodies.
CREATE TABLE twe.travel_pack_shares (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  revision_id UUID NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('development','test','staging','production')),
  recipient_email TEXT NOT NULL CHECK (length(recipient_email) BETWEEN 3 AND 254 AND recipient_email=lower(recipient_email)),
  recipient_name TEXT NOT NULL CHECK (length(recipient_name) BETWEEN 1 AND 160),
  generation INTEGER NOT NULL CHECK (generation>0),
  trip_end_date DATE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL,
  revoked_at TIMESTAMPTZ,
  client_message_id UUID NOT NULL UNIQUE,
  staff_message_id UUID NOT NULL UNIQUE,
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','processing','sent','failed','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_attempt_at TIMESTAMPTZ,
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  last_error_code TEXT CHECK (last_error_code IS NULL OR length(last_error_code)<=120),
  UNIQUE (organisation_id,id),
  UNIQUE (organisation_id,plan_id,recipient_email,generation),
  FOREIGN KEY (organisation_id,plan_id,revision_id) REFERENCES twe.travel_plan_revisions(organisation_id,plan_id,id),
  FOREIGN KEY (organisation_id,created_by) REFERENCES twe.staff_users(organisation_id,id),
  FOREIGN KEY (organisation_id,client_message_id) REFERENCES twe.communication_messages(organisation_id,id),
  FOREIGN KEY (organisation_id,staff_message_id) REFERENCES twe.communication_messages(organisation_id,id),
  CHECK (client_message_id<>staff_message_id),
  CHECK (expires_at>created_at AND expires_at=((trip_end_date+8)::timestamp AT TIME ZONE 'UTC')),
  CHECK (revoked_at IS NULL OR revoked_at>=created_at),
  CHECK ((delivery_status='processing')=(lease_token IS NOT NULL AND lease_until IS NOT NULL))
);
CREATE UNIQUE INDEX travel_pack_shares_active_idx ON twe.travel_pack_shares(organisation_id,plan_id,recipient_email) WHERE revoked_at IS NULL;
CREATE INDEX travel_pack_shares_queue_idx ON twe.travel_pack_shares(organisation_id,environment,available_at,created_at) WHERE delivery_status IN ('pending','processing');
CREATE INDEX travel_pack_shares_expiry_idx ON twe.travel_pack_shares(organisation_id,environment,expires_at) WHERE revoked_at IS NULL;
