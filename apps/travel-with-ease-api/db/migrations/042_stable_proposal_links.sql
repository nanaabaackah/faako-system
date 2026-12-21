-- Stable client links: an approved amendment now refreshes the existing
-- proposal share in place instead of revoking it, so the link a client already
-- holds keeps working. A refreshed share receives a new seven-day window
-- measured from refreshed_at. Shares that were never refreshed keep the
-- original created_at bound, so the previous application release remains
-- compatible with this schema.
ALTER TABLE twe.proposal_shares ADD COLUMN refreshed_at TIMESTAMPTZ;

DO $$
DECLARE
  existing TEXT;
BEGIN
  SELECT conname INTO existing
  FROM pg_constraint
  WHERE conrelid='twe.proposal_shares'::regclass AND contype='c'
    AND pg_get_constraintdef(oid) LIKE '%expires_at%7 days%';
  IF existing IS NULL THEN
    RAISE EXCEPTION 'proposal_shares expiry window constraint not found';
  END IF;
  EXECUTE format('ALTER TABLE twe.proposal_shares DROP CONSTRAINT %I',existing);
END $$;

ALTER TABLE twe.proposal_shares
  ADD CONSTRAINT proposal_shares_expiry_window_check
    CHECK (expires_at > created_at
      AND expires_at <= COALESCE(refreshed_at,created_at) + interval '7 days'),
  ADD CONSTRAINT proposal_shares_refreshed_at_check
    CHECK (refreshed_at IS NULL OR refreshed_at >= created_at);
