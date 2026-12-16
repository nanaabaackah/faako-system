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
  UNIQUE (organisation_id,plan_id,recipient_email,generation),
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

-- Each group member has a separate capability; reissuing revokes only that member's previous generation.
CREATE UNIQUE INDEX proposal_shares_active_idx
  ON twe.proposal_shares (organisation_id,plan_id,lower(recipient_email)) WHERE revoked_at IS NULL;
CREATE INDEX proposal_shares_queue_idx
  ON twe.proposal_shares (organisation_id,environment,available_at,created_at)
  WHERE delivery_status IN ('pending','processing');
CREATE INDEX proposal_shares_expiry_idx
  ON twe.proposal_shares (organisation_id,environment,expires_at)
  WHERE revoked_at IS NULL;

-- An immutable roster is locked to the approved revision before sending.
-- Membership and decisions must not be inferred from email delivery status.
CREATE TABLE twe.proposal_participants (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  revision_id UUID NOT NULL,
  email TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254 AND email=lower(email)),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id,plan_id,revision_id,email),
  UNIQUE (organisation_id,plan_id,revision_id,id),
  FOREIGN KEY (organisation_id,plan_id,revision_id) REFERENCES twe.travel_plan_revisions(organisation_id,plan_id,id)
);

ALTER TABLE twe.proposal_shares ADD COLUMN participant_id UUID NOT NULL;
ALTER TABLE twe.proposal_shares ADD CONSTRAINT proposal_shares_participant_fk
  FOREIGN KEY (organisation_id,plan_id,revision_id,participant_id) REFERENCES twe.proposal_participants(organisation_id,plan_id,revision_id,id);
CREATE TABLE twe.proposal_participant_decisions (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  revision_id UUID NOT NULL,
  participant_id UUID NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('accepted','declined','changes_requested')),
  selected_option_id UUID,
  terms_version TEXT NOT NULL CHECK (length(terms_version) BETWEEN 1 AND 80),
  comment TEXT CHECK (comment IS NULL OR length(comment)<=2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id,plan_id,revision_id,participant_id),
  FOREIGN KEY (organisation_id,plan_id,revision_id,participant_id) REFERENCES twe.proposal_participants(organisation_id,plan_id,revision_id,id)
);
CREATE TRIGGER immutable_proposal_participants BEFORE UPDATE OR DELETE ON twe.proposal_participants
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();
CREATE TRIGGER immutable_proposal_participant_decisions BEFORE UPDATE OR DELETE ON twe.proposal_participant_decisions
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();

-- No raw capability or duplicate itinerary JSON is stored. Operational queue
-- state is compact; sharing and provider evidence remain business records.
