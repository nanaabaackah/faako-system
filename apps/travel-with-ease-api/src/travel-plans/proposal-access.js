import { TravelPlanError } from "./schema.js";

// Clients always receive the same generic message. The reason is a fixed
// category for diagnostic logs; it never contains the link or the recipient.
export function linkUnavailable(message, reason) {
  return Object.assign(new TravelPlanError(404, "not_found", message), { reason });
}
export function logRefusedLink(logger, eventName, error, requestId) {
  if (error?.reason) logger?.warn?.({ eventName, reason: error.reason, requestId }, "Private client link refused");
}

// Shared by the proposal view, email verification and decisions, so a link that
// opens the proposal is also the link that can answer it. Locks plan first.
export async function openProposalShare(client, { organisationId, environment, capabilities }, link, proof = null) {
  const refuse = reason => linkUnavailable("This proposal link is unavailable or expired.", reason);
  const shareId = capabilities.shareId(link);
  if (!shareId) throw refuse("malformed");
  const lookup = (await client.query("SELECT plan_id FROM twe.proposal_shares WHERE organisation_id=$1 AND environment=$2 AND id=$3", [organisationId, environment, shareId])).rows[0];
  if (!lookup) throw refuse("not_found");
  const plan = (await client.query("SELECT id,stage,status,approved_revision_id,client_updated_at,destination FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE", [organisationId, lookup.plan_id])).rows[0];
  if (!plan || plan.stage !== "proposal") throw refuse("plan_status");
  const share = (await client.query("SELECT *,expires_at>now() AS active FROM twe.proposal_shares WHERE organisation_id=$1 AND environment=$2 AND id=$3 AND plan_id=$4 FOR UPDATE", [organisationId, environment, shareId, plan.id])).rows[0];
  if (!share) throw refuse("not_found");
  if (share.revoked_at) throw refuse("revoked");
  if (!share.active) throw refuse("expired");
  if (share.revision_id !== plan.approved_revision_id) throw refuse("revision");
  // A published update is "approved" until its email leaves. The client already
  // holds this link, so a refreshed share stays open during that window.
  if (!(["sent", "viewed", "accepted", "declined"].includes(plan.status) || (plan.status === "approved" && share.refreshed_at))) throw refuse("plan_status");
  if (!capabilities.verifyLink(share, link)) {
    // Links issued before stable links were signed for one revision. Accept one
    // only if we signed it for this share, recipient and an earlier revision.
    const earlier = capabilities.isLegacyLink(link)
      ? (await client.query("SELECT revision_id,id AS participant_id FROM twe.proposal_participants WHERE organisation_id=$1 AND plan_id=$2 AND email=$3", [organisationId, plan.id, share.recipient_email])).rows : [];
    if (!capabilities.verifyEarlierLink(share, link, earlier)) throw refuse("signature");
  }
  if (proof !== null && !capabilities.verifyRecipient(share, proof)) throw new TravelPlanError(401, "verification_required", "Verify your email to open this proposal.");
  return { plan, share };
}
