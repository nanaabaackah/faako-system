-- Staff mark a Travel Pack made from scratch or a template as a group trip, so
-- its flights get one seat box per traveller. Packs from a group proposal or a
-- group enquiry are already group trips and keep that rule. Additive: existing
-- packs default to not marked, which is how they behave today. The marker is a
-- column rather than part of the pack content, so the previous release, which
-- ignores the column, can still read every pack.
--
-- Rollback: code first; the previous release ignores the column, so it can stay.
-- Remove the column and its check only in a later reviewed migration, if ever.
ALTER TABLE twe.travel_plans ADD COLUMN group_trip_marked BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE twe.travel_plans ADD CONSTRAINT travel_plans_group_trip_marker_source
  CHECK (NOT group_trip_marked OR (stage = 'pack' AND source_kind IN ('scratch','template')));
