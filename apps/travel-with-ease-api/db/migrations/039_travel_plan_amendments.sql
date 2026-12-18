-- Keep the delivered/accepted revision and status live while an update is edited.
-- Existing rows are unchanged. The draft and approved revision FKs already enforce plan ownership.
ALTER TABLE twe.travel_plans
  ADD COLUMN amendment_status TEXT CHECK (amendment_status IN ('draft','ready_for_review','approved')),
  ADD CONSTRAINT travel_plan_amendment_has_published_revision CHECK (
    amendment_status IS NULL OR (approved_revision_id IS NOT NULL AND draft_revision_id IS NOT NULL AND draft_revision_id <> approved_revision_id)
  );
