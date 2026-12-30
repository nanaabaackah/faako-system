-- One bounded verification state per share. No plaintext verification code,
-- recipient proof or proposal link is persisted.
CREATE TABLE twe.proposal_verifications (
  organisation_id UUID NOT NULL,
  share_id UUID NOT NULL,
  challenge_id UUID NOT NULL,
  code_mac TEXT CHECK (code_mac IS NULL OR code_mac ~ '^[0-9a-f]{64}$'),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  send_count INTEGER NOT NULL CHECK (send_count BETWEEN 1 AND 10),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  PRIMARY KEY (organisation_id,share_id),
  FOREIGN KEY (organisation_id,share_id) REFERENCES twe.proposal_shares(organisation_id,id),
  CHECK (expires_at > issued_at AND expires_at <= issued_at + interval '10 minutes')
);
-- One immutable terms snapshot per approved revision, shared by every member.
CREATE TABLE twe.proposal_terms_snapshots (
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  revision_id UUID NOT NULL,
  terms_version TEXT NOT NULL CHECK (length(terms_version) BETWEEN 1 AND 80),
  terms_text TEXT NOT NULL CHECK (length(terms_text) BETWEEN 1 AND 12000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id,plan_id,revision_id),
  FOREIGN KEY (organisation_id,plan_id,revision_id) REFERENCES twe.travel_plan_revisions(organisation_id,plan_id,id)
);
CREATE TRIGGER immutable_proposal_terms_snapshots BEFORE UPDATE OR DELETE ON twe.proposal_terms_snapshots
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();
