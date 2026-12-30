import { appendAudit } from "../audit.js";
import { TravelPlanError } from "./schema.js";

// Proposals are for group trips only (owner decision, 28 Dec 2026). Other
// trips get a travel plan, which the client receives through Travel Pack
// delivery. A plan made from an enquiry follows that enquiry's current
// service, checked live. Plans made from scratch or a template are allowed:
// staff created them as group proposals on purpose.

export const PROPOSAL_GROUP_ONLY = "proposal_group_only";
export const proposalGroupOnlyMessage = "Proposals are only for group trips. Create a travel plan instead.";
export const GROUP_SERVICE_ID = "group";

// SQL for "this plan may be sent as a proposal", for a travel_plans alias.
export const proposalAllowedSql = (plan = "p") => `(${plan}.source_kind <> 'enquiry' OR EXISTS (
  SELECT 1 FROM twe.enquiries trip_enquiry WHERE trip_enquiry.organisation_id=${plan}.organisation_id
    AND trip_enquiry.id=${plan}.source_enquiry_id AND trip_enquiry.details->>'selectedServiceId'='${GROUP_SERVICE_ID}'))`;

// SQL for "staff may mark this pack as a group trip" (migration 052): a pack made
// from scratch or a template, which has no proposal or enquiry to go by.
export const groupTripSwitchableSql = (plan = "p") => `(${plan}.stage = 'pack' AND ${plan}.source_kind IN ('scratch','template') AND ${plan}.proposal_snapshot_revision_id IS NULL)`;

// SQL for "this plan is a group trip", for a travel_plans alias: it became a
// pack from a group proposal, its enquiry asked for a group trip, or staff
// marked a scratch or template pack as one.
export const groupTripSql = (plan = "p") => `(${plan}.group_trip_marked OR ${plan}.proposal_snapshot_revision_id IS NOT NULL OR (${plan}.source_kind = 'enquiry' AND EXISTS (
  SELECT 1 FROM twe.enquiries group_enquiry WHERE group_enquiry.organisation_id=${plan}.organisation_id
    AND group_enquiry.id=${plan}.source_enquiry_id AND group_enquiry.details->>'selectedServiceId'='${GROUP_SERVICE_ID}')))`;

// SQL for the names of participants who accepted the proposal a pack came
// from, in roster order. Staff use them to label seats; never sent to clients.
export const groupTravellersSql = (plan = "p") => `COALESCE((SELECT json_agg(traveller.name ORDER BY traveller.created_at, lower(traveller.name), traveller.id)
  FROM twe.proposal_participants traveller JOIN twe.proposal_participant_decisions traveller_decision
    ON traveller_decision.organisation_id=traveller.organisation_id AND traveller_decision.plan_id=traveller.plan_id
    AND traveller_decision.revision_id=traveller.revision_id AND traveller_decision.participant_id=traveller.id AND traveller_decision.decision='accepted'
  WHERE traveller.organisation_id=${plan}.organisation_id AND traveller.plan_id=${plan}.id AND traveller.revision_id=${plan}.proposal_snapshot_revision_id), '[]'::json)`;

export class ProposalGroupOnlyError extends TravelPlanError {
  constructor(recordId) {
    super(409, PROPOSAL_GROUP_ONLY, proposalGroupOnlyMessage);
    this.recordId = recordId;
  }
}

export async function enquiryIsGroup(client, organisationId, enquiryId) {
  const { rows } = await client.query("SELECT details->>'selectedServiceId' AS service FROM twe.enquiries WHERE organisation_id=$1 AND id=$2", [organisationId, enquiryId]);
  return rows[0]?.service === GROUP_SERVICE_ID;
}

export async function proposalAllowed(client, organisationId, planId) {
  const { rows } = await client.query(`SELECT ${proposalAllowedSql("p")} AS allowed FROM twe.travel_plans p WHERE p.organisation_id=$1 AND p.id=$2`, [organisationId, planId]);
  return rows[0]?.allowed === true;
}

export async function assertProposalAllowed(client, organisationId, planId) {
  if (!await proposalAllowed(client, organisationId, planId)) throw new ProposalGroupOnlyError(planId);
}

// The refused request's own transaction rolls back, so the audit record is
// written separately. It holds only references, never personal details.
export async function auditProposalRefusal(pool, error, { organisationId, actor, requestId }) {
  if (!(error instanceof ProposalGroupOnlyError)) return;
  await appendAudit(pool, { organisationId, actorId: actor?.id || null, action: "travel_plan.proposal_rejected_not_group", recordId: error.recordId, requestId });
}
