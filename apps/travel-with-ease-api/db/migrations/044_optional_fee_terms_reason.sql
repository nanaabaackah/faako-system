-- Staff no longer explain payment terms. Existing reasons are kept, and the
-- previous release, which always writes one, stays compatible.
ALTER TABLE twe.travel_plan_fee_terms ALTER COLUMN reason DROP NOT NULL;
