-- Share only a pinned approved proposal revision. Delivery state is kept
-- separately from the proposal's business status and from its immutable body.
CREATE TABLE twe.proposal_shares (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  revision_id UUID NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('development','test','staging','production')),
  generation INTEGER NOT NULL CHECK (generation > 0),
  recipient_email TEXT NOT NULL CHECK (length(recipient_email) BETWEEN 3 AND 254),
  recipient_name TEXT CHECK (recipient_name IS NULL OR length(recipient_name) <= 160),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  first_viewed_at TIMESTAMPTZ,
  last_viewed_at TIMESTAMPTZ,
  client_message_id UUID NOT NULL,
  staff_message_id UUID NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','processing','sent','failed','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_attempt_at TIMESTAMPTZ,
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  last_error_code TEXT CHECK (last_error_code IS NULL OR length(last_error_code) <= 120),
  UNIQUE (organisation_id,id),
  UNIQUE (organisation_id,plan_id,generation),
  UNIQUE (client_message_id),
  UNIQUE (staff_message_id),
  FOREIGN KEY (organisation_id,plan_id,revision_id) REFERENCES twe.travel_plan_revisions(organisation_id,plan_id,id),
  FOREIGN KEY (organisation_id,created_by) REFERENCES twe.staff_users(organisation_id,id),
  FOREIGN KEY (organisation_id,client_message_id) REFERENCES twe.communication_messages(organisation_id,id),
  FOREIGN KEY (organisation_id,staff_message_id) REFERENCES twe.communication_messages(organisation_id,id),
  CHECK (client_message_id <> staff_message_id),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '7 days'),
  CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  CHECK (last_viewed_at IS NULL OR (first_viewed_at IS NOT NULL AND last_viewed_at >= first_viewed_at)),
  CHECK ((delivery_status = 'processing') = (lease_token IS NOT NULL AND lease_until IS NOT NULL))
);

-- Reissuing a link must revoke the previous generation transactionally.
CREATE UNIQUE INDEX proposal_shares_active_idx
  ON twe.proposal_shares (organisation_id,plan_id) WHERE revoked_at IS NULL;
CREATE INDEX proposal_shares_queue_idx
  ON twe.proposal_shares (organisation_id,environment,available_at,created_at)
  WHERE delivery_status IN ('pending','processing');
CREATE INDEX proposal_shares_expiry_idx
  ON twe.proposal_shares (organisation_id,environment,expires_at)
  WHERE revoked_at IS NULL;

-- No raw capability or duplicate itinerary JSON is stored. Operational queue
-- state is compact; sharing and provider evidence remain business records.
