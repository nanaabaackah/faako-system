-- Bounded scans of expired verification material; preserve resend counters.
CREATE INDEX proposal_verifications_retention_idx ON twe.proposal_verifications(organisation_id,expires_at,share_id) WHERE code_mac IS NOT NULL;
CREATE INDEX travel_pack_verifications_retention_idx ON twe.travel_pack_verifications(organisation_id,expires_at,share_id) WHERE code_mac IS NOT NULL;
