-- Bounded single-use verification for travel packs, separate from proposal links.
CREATE TABLE twe.travel_pack_verifications (
  organisation_id UUID NOT NULL,
  share_id UUID NOT NULL,
  challenge_id UUID NOT NULL,
  code_mac TEXT CHECK (code_mac IS NULL OR code_mac ~ '^[0-9a-f]{64}$'),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  send_count INTEGER NOT NULL CHECK (send_count BETWEEN 1 AND 10),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  PRIMARY KEY (organisation_id,share_id),
  FOREIGN KEY (organisation_id,share_id) REFERENCES twe.travel_pack_shares(organisation_id,id),
  CHECK (expires_at > issued_at AND expires_at <= issued_at + interval '10 minutes')
);
