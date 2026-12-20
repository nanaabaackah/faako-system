-- Publication metadata and post-conversion proposal relationships extend the
-- shared TravelPlan aggregate without changing or deleting prior revisions.
ALTER TABLE twe.travel_plans
  ADD COLUMN amendment_base_revision_id UUID,
  ADD COLUMN related_pack_id UUID,
  ADD COLUMN applied_proposal_id UUID,
  ADD COLUMN applied_proposal_revision_id UUID,
  ADD COLUMN client_updated_at TIMESTAMPTZ;

ALTER TABLE twe.travel_plans
  ADD CONSTRAINT travel_plan_amendment_base_revision_fk
    FOREIGN KEY (organisation_id,id,amendment_base_revision_id)
    REFERENCES twe.travel_plan_revisions(organisation_id,plan_id,id),
  ADD CONSTRAINT travel_plan_related_pack_fk
    FOREIGN KEY (organisation_id,related_pack_id)
    REFERENCES twe.travel_plans(organisation_id,id),
  ADD CONSTRAINT travel_plan_applied_proposal_fk
    FOREIGN KEY (organisation_id,applied_proposal_id)
    REFERENCES twe.travel_plans(organisation_id,id),
  ADD CONSTRAINT travel_plan_applied_proposal_revision_fk
    FOREIGN KEY (organisation_id,applied_proposal_id,applied_proposal_revision_id)
    REFERENCES twe.travel_plan_revisions(organisation_id,plan_id,id),
  ADD CONSTRAINT travel_plan_related_pack_stage_check
    CHECK (related_pack_id IS NULL OR stage='proposal'),
  ADD CONSTRAINT travel_plan_applied_proposal_stage_check
    CHECK ((applied_proposal_id IS NULL AND applied_proposal_revision_id IS NULL)
      OR (stage='pack' AND applied_proposal_id IS NOT NULL AND applied_proposal_revision_id IS NOT NULL));

UPDATE twe.travel_plans
SET client_updated_at=updated_at
WHERE approved_revision_id IS NOT NULL AND client_updated_at IS NULL;

CREATE INDEX travel_plans_related_pack_idx
  ON twe.travel_plans(organisation_id,related_pack_id,updated_at DESC)
  WHERE related_pack_id IS NOT NULL AND archived_at IS NULL;

ALTER TABLE twe.proposal_participant_decisions
  ADD COLUMN carried_from_decision_id UUID,
  ADD CONSTRAINT proposal_decision_tenant_identity_unique
    UNIQUE (organisation_id,plan_id,id),
  ADD CONSTRAINT proposal_decision_carry_forward_fk
    FOREIGN KEY (organisation_id,plan_id,carried_from_decision_id)
    REFERENCES twe.proposal_participant_decisions(organisation_id,plan_id,id);
