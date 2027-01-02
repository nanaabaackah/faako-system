import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { TravelPlanRepository } from "../../src/travel-plans/repository.js";
import { ProposalParticipants } from "../../src/travel-plans/participants.js";
import { ProposalDelivery } from "../../src/travel-plans/proposal-delivery.js";
import { auditProposalRefusal, PROPOSAL_GROUP_ONLY } from "../../src/travel-plans/trip-type.js";
import { publishTerms } from "./terms-fixture.js";

// Proposals are for group trips only. Non-group enquiries get a travel plan,
// delivered as a Travel Pack. Older plans keep opening and delivering.
export async function tripTypeChecks({ pool, organisationId, staffId }) {
  const editor = { id: staffId, role: "editor", organisationId };
  const owner = { id: staffId, role: "owner", organisationId };
  const repository = new TravelPlanRepository(pool, organisationId);
  const groupOnly = { status: 409, code: PROPOSAL_GROUP_ONLY };
  const enquiry = async (service) => {
    const id = randomUUID();
    await pool.query(`INSERT INTO twe.enquiries (id, organisation_id, kind, status, contact, details, notice_at)
      VALUES ($1, $2, 'personalised', 'new', $3, $4, now())`, [id, organisationId,
      { name: "Trip Type Drill", email: "trip-type@example.invalid", phone: "+233200000001" },
      { entryType: "service", destination: "Accra", ...(service ? { selectedServiceId: service, selectedServiceTitle: service } : {}) }]);
    return id;
  };
  const body = (title) => ({ schemaVersion: 1, trip: { title, destination: "Accra", startDate: "2028-03-01", endDate: "2028-03-05", currency: "USD" },
    cover: { layout: "editorial", headline: title, heroMediaId: null }, sections: [],
    closing: { visible: true, heading: "Ready", message: "Synthetic closing", action: "confirm", mediaId: null } });
  const groupEnquiry = await enquiry("group"), soloEnquiry = await enquiry("full_planning"), packageEnquiry = await enquiry(null);

  // Group enquiries become proposals; everything else becomes a travel plan.
  const groupProposal = await repository.create({ sourceKind: "enquiry", sourceId: groupEnquiry, stage: "proposal", body: body("Group trip") }, editor, "trip-group");
  assert.equal((await repository.get(groupProposal.reference)).proposal_allowed, true);
  for (const id of [soloEnquiry, packageEnquiry]) {
    let refusal;
    await assert.rejects(repository.create({ sourceKind: "enquiry", sourceId: id, stage: "proposal", body: body("Solo trip") }, editor, "trip-solo-proposal"),
      (error) => { refusal = error; return error.status === groupOnly.status && error.code === groupOnly.code; });
    await auditProposalRefusal(pool, refusal, { organisationId, actor: editor, requestId: "trip-solo-proposal" });
    const plan = await repository.create({ sourceKind: "enquiry", sourceId: id, stage: "pack", body: body("Solo trip") }, editor, "trip-solo-plan");
    assert.equal(plan.stage, "pack");
  }
  const audit = (await pool.query("SELECT record_id, actor_id FROM twe.audit_records WHERE organisation_id=$1 AND action='travel_plan.proposal_rejected_not_group' AND request_id='trip-solo-proposal' ORDER BY created_at",
    [organisationId])).rows;
  assert.deepEqual(audit.map(row => row.record_id).sort(), [soloEnquiry, packageEnquiry].sort());
  assert.ok(audit.every(row => row.actor_id === staffId));
  // Scratch proposals stay allowed: staff chose a group proposal on purpose.
  const scratch = await repository.create({ sourceKind: "scratch", sourceId: null, body: body("Scratch group") }, editor, "trip-scratch");
  assert.equal((await repository.get(scratch.reference)).proposal_allowed, true);

  // An older proposal made from a non-group enquiry, never sent.
  const legacy = await repository.create({ sourceKind: "enquiry", sourceId: groupEnquiry, stage: "proposal", body: body("Older solo proposal") }, editor, "trip-legacy");
  await pool.query("UPDATE twe.travel_plans SET source_enquiry_id=$3 WHERE organisation_id=$1 AND id=$2", [organisationId, legacy.id, soloEnquiry]);
  await repository.approve(legacy.reference, 1, owner, "trip-legacy-approve");
  const opened = await repository.get(legacy.reference);
  assert.equal(opened.proposal_allowed, false);
  assert.equal(opened.proposal_shared, false);
  const participants = new ProposalParticipants(pool, organisationId);
  const roster = (prefix) => ({ expectedVersion: 1, participants: [{ name: "A", email: `${prefix}-a@example.invalid` }, { name: "B", email: `${prefix}-b@example.invalid` }] });
  await assert.rejects(participants.lockRoster(legacy.reference, roster("legacy"), owner, "trip-legacy-roster"), groupOnly);
  const config = { environment: "test", portalOrigin: "https://portal.example.invalid" };
  const terms = await publishTerms(pool, organisationId, staffId, "Synthetic proposal terms.");
  const delivery = new ProposalDelivery(pool, organisationId, config);
  await assert.rejects(delivery.queue(legacy.reference, 1, owner, "trip-legacy-send"), groupOnly);
  await assert.rejects(repository.startAmendment(legacy.reference, 1, editor, "trip-legacy-update"), groupOnly);
  // A group proposal can't be turned into a travel plan, only accepted.
  await repository.approve(groupProposal.reference, 1, owner, "trip-group-approve");
  await assert.rejects(repository.turnIntoTravelPlan(groupProposal.reference, 1, editor, "trip-group-turn"), { status: 409, code: "conflict" });
  await assert.rejects(repository.turnIntoTravelPlan(legacy.reference, 0, editor, "trip-legacy-stale"), { status: 409 });
  const turned = await repository.turnIntoTravelPlan(legacy.reference, 1, editor, "trip-legacy-turn");
  assert.deepEqual([turned.stage, turned.status, turned.version], ["pack", "draft", 2]);
  const pack = await repository.get(legacy.reference);
  assert.deepEqual([pack.stage, pack.status, pack.approved_revision_id, pack.body.trip.title], ["pack", "draft", null, "Older solo proposal"]);
  assert.deepEqual((await repository.history(legacy.reference)).map(item => item.stage), ["pack", "proposal"]);
  assert.ok((await repository.list({ stage: "pack" })).some(item => item.reference === legacy.reference));

  // An older non-group proposal that already went out: the client's link and
  // revocation keep working, resending is refused, and acceptance still
  // converts it into a Travel Pack.
  const sent = await repository.create({ sourceKind: "enquiry", sourceId: groupEnquiry, stage: "proposal", body: body("Sent solo proposal") }, editor, "trip-sent");
  await repository.approve(sent.reference, 1, owner, "trip-sent-approve");
  const locked = await participants.lockRoster(sent.reference, roster("sent"), owner, "trip-sent-roster");
  await delivery.queue(sent.reference, 1, owner, "trip-sent-send");
  await pool.query("UPDATE twe.travel_plans SET source_enquiry_id=$3 WHERE organisation_id=$1 AND id=$2", [organisationId, sent.id, soloEnquiry]);
  assert.equal((await repository.get(sent.reference)).proposal_shared, true);
  await assert.rejects(repository.turnIntoTravelPlan(sent.reference, 1, editor, "trip-sent-turn"), { status: 409, code: "conflict" });
  const shares = (await pool.query("SELECT id, client_message_id, participant_id FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 ORDER BY participant_id", [organisationId, sent.id])).rows;
  assert.equal(shares.length, 2);
  await pool.query("UPDATE twe.proposal_shares SET delivery_status='sent' WHERE organisation_id=$1 AND plan_id=$2", [organisationId, sent.id]);
  const link = (share, action) => ({ expectedVersion: 1, participantId: share.participant_id, shareId: share.id, messageId: share.client_message_id, action });
  await assert.rejects(delivery.manage(sent.reference, link(shares[0], "resend"), owner, "trip-sent-resend"), groupOnly);
  await assert.rejects(delivery.manage(sent.reference, link(shares[0], "regenerate"), owner, "trip-sent-regenerate"), groupOnly);
  assert.deepEqual(await delivery.manage(sent.reference, link(shares[0], "revoke"), owner, "trip-sent-revoke"), { action: "revoke" });
  const approved = await repository.get(sent.reference);
  for (const item of locked.items) {
    await pool.query("INSERT INTO twe.proposal_participant_decisions(id,organisation_id,plan_id,revision_id,participant_id,decision,terms_version) VALUES($1,$2,$3,$4,$5,'accepted',$6)",
      [randomUUID(), organisationId, sent.id, approved.approved_revision_id, item.id, terms.version]);
  }
  await pool.query("UPDATE twe.travel_plans SET status='accepted' WHERE organisation_id=$1 AND id=$2", [organisationId, sent.id]);
  assert.equal((await repository.convertAcceptedProposal(sent.reference, 1, owner, "trip-sent-convert")).stage, "pack");
}
