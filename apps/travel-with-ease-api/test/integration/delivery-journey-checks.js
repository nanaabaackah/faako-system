import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import express from "express";
import { createLimiter } from "../../src/app.js";
import { TravelPlanRepository } from "../../src/travel-plans/repository.js";
import { TravelPlanPayments } from "../../src/travel-plans/payments.js";
import { ProposalParticipants } from "../../src/travel-plans/participants.js";
import { ProposalDelivery, createProposalOutbox, deliverOneProposal } from "../../src/travel-plans/proposal-delivery.js";
import { createProposalCapabilities } from "../../src/travel-plans/proposal-capabilities.js";
import { ProposalClient } from "../../src/travel-plans/proposal-client.js";
import { proposalPublicRoutes } from "../../src/travel-plans/proposal-public-routes.js";
import { TravelPackDelivery } from "../../src/travel-plans/pack-delivery.js";
import { createPackOutbox, deliverOnePack } from "../../src/travel-plans/pack-outbox.js";
import { createPackCapabilities } from "../../src/travel-plans/pack-capabilities.js";
import { TravelPackClient } from "../../src/travel-plans/pack-client.js";
import { packPublicRoutes } from "../../src/travel-plans/pack-public-routes.js";
import { shareIdFromLink } from "../../src/travel-plans/public-limits.js";
import { FeedbackRepository } from "../../src/feedback/repository.js";
import { FeedbackOutbox, deliverOneFeedback } from "../../src/feedback/outbox.js";
import { createFeedbackCapabilities } from "../../src/feedback/capabilities.js";
import { feedbackPublicRoutes } from "../../src/feedback/routes.js";
import { publishTerms } from "./terms-fixture.js";
import { ResendDeliveryEvents } from "../../src/notifications/resend-webhook.js";

// What a client does with each email, end to end: the real outboxes send
// through a capturing sender, and the client uses the real public HTTP routes
// (access code, open, respond), as the restricted runtime role. Then staff
// resend, regenerate and revoke, and links expire. Runs last: draining the
// outboxes also delivers rows other checks left queued.
export async function deliveryJourneyChecks({ pool, organisationId, staffId }) {
  const editor = { id: staffId, role: "editor", organisationId };
  const owner = { ...editor, role: "owner" };
  const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const key = Buffer.alloc(32, 11), linkConfig = { environment: "test", key };
  const notification = { environment: "test", from: "Travel With Ease <hello@travelwitheasegh.com>", portalOrigin: "http://localhost:5188" };
  const sent = [];
  const sender = { config: notification, async sendMessage(payload, idempotencyKey) { sent.push({ ...payload, idempotencyKey }); return "journey-" + sent.length; } };
  const origin = "https://staging.travelwitheasegh.com";
  const client = await pool.connect();
  await client.query("SET ROLE twe_test_runtime");
  const query = (...args) => client.query(...args);
  const runtime = { query, connect: async () => ({ query, release() {} }) };
  const feedbackCapabilities = createFeedbackCapabilities({ environment: "test", key: Buffer.alloc(32, 12) });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.requestId = randomUUID(); next(); });
  app.use("/api/public/proposals", proposalPublicRoutes({ service: new ProposalClient(runtime, organisationId, "test", createProposalCapabilities(linkConfig), key, sender), allowedOrigins: [origin], limiter: createLimiter }));
  app.use("/api/public/travel-packs", packPublicRoutes({ service: new TravelPackClient(runtime, organisationId, "test", createPackCapabilities(linkConfig), key, sender), allowedOrigins: [origin], limiter: createLimiter }));
  app.use("/api/public/feedback", feedbackPublicRoutes({ repository: new FeedbackRepository(runtime, organisationId, "test", { capabilities: feedbackCapabilities }), allowedOrigins: [origin], limiter: createLimiter }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const post = async (path, body, cookie = "") => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: "POST", body: JSON.stringify(body),
      headers: { origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) } });
    const text = await response.text();
    let json = null; try { json = JSON.parse(text); } catch { /* 403 has no JSON body */ }
    return { status: response.status, body: json, cookie: (response.headers.get("set-cookie") || "").split(";")[0] };
  };
  const linkFor = (share, marker) => sent.map(mail => mail.text.match(new RegExp(marker + "#access=([A-Za-z0-9._-]+)"))?.[1]).filter(Boolean)
    .filter(link => shareIdFromLink(link) === share.id).at(-1);
  const codeFrom = () => sent.at(-1).text.match(/\b([0-9]{6})\b/)[1];
  // Request a code, fail once with a wrong one, then verify: returns the cookie.
  const verify = async (base, link) => {
    const before = sent.length;
    assert.equal((await post(base + "/request-code", { link })).status, 200);
    assert.equal(sent.length, before + 1, "One code email");
    assert.equal(sent.at(-1).to[0], "testing@travelwitheasegh.com", "Outside production every code goes to the test mailbox");
    const code = codeFrom();
    assert.equal((await post(base + "/verify-code", { link, code: code === "000000" ? "111111" : "000000" })).status, 400, "A wrong code is refused");
    const verified = await post(base + "/verify-code", { link, code });
    assert.equal(verified.status, 200);
    assert.match(verified.cookie, /^twe_(proposal|pack)_[0-9a-f-]{36}=/, "The proof is an HttpOnly cookie, never JSON");
    assert.equal(JSON.stringify(verified.body).includes(verified.cookie.split("=")[1]), false);
    return verified.cookie;
  };
  try {
    // PROPOSAL: send, code, open, respond, resend, regenerate, revoke, expiry.
    const terms = await publishTerms(pool, organisationId, staffId, "Journey terms: the planning fee is paid first.");
    const plans = new TravelPlanRepository(pool, organisationId);
    const proposalBody = { schemaVersion: 1, trip: { title: "Journey proposal", destination: "Accra", startDate: day(60), endDate: day(65), currency: "USD" },
      cover: { layout: "editorial", headline: "Journey proposal", heroMediaId: null }, sections: [], closing: { visible: true, heading: "Next", message: "Synthetic", action: "confirm" } };
    const proposal = await plans.create({ sourceKind: "scratch", sourceId: null, body: proposalBody }, editor, "journey-proposal-create");
    await plans.approve(proposal.reference, 1, owner, "journey-proposal-approve");
    const roster = await new ProposalParticipants(pool, organisationId).lockRoster(proposal.reference, { expectedVersion: 1,
      participants: [{ name: "Journey A", email: "journey-a@example.invalid" }, { name: "Journey B", email: "journey-b@example.invalid" }] }, owner, "journey-roster");
    const proposalDelivery = new ProposalDelivery(runtime, organisationId, { ...linkConfig, portalOrigin: notification.portalOrigin });
    await proposalDelivery.queue(proposal.reference, 1, owner, "journey-proposal-send");
    const proposalOutbox = createProposalOutbox(runtime, organisationId, notification, linkConfig);
    const drainProposals = async () => { while (await deliverOneProposal(proposalOutbox, sender)) { /* drain */ } };
    await drainProposals();
    const shares = async () => (await pool.query("SELECT * FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 ORDER BY recipient_email,generation", [organisationId, proposal.id])).rows;
    let [shareA, shareB] = await shares();
    assert.deepEqual([shareA.delivery_status, shareB.delivery_status], ["sent", "sent"]);
    const linkA = linkFor(shareA, "/proposal"), linkB = linkFor(shareB, "/proposal");
    assert.ok(linkA && linkB && linkA !== linkB, "Each traveller gets their own link");
    assert.ok(sent.filter(mail => mail.text.includes("section=plans")).every(mail => !/access=/.test(mail.text)), "Staff copies carry no client link");
    assert.equal((await post("/api/public/proposals/view", { link: linkA })).status, 401, "Opening needs the access code first");
    const cookieA = await verify("/api/public/proposals", linkA);
    const opened = await post("/api/public/proposals/view", { link: linkA }, cookieA);
    assert.equal(opened.status, 200);
    assert.deepEqual([opened.body.data.proposal.trip.title, opened.body.data.terms], ["Journey proposal", terms]);
    assert.equal((await post("/api/public/proposals/view", { link: linkB }, cookieA.replace(shareA.id, shareB.id))).status, 401, "One traveller's proof never opens another's link");
    const decided = await post("/api/public/proposals/decision", { link: linkA, decision: { decision: "accepted", termsVersion: terms.version } }, cookieA);
    assert.equal(decided.status, 200);
    assert.equal((await pool.query("SELECT terms_version FROM twe.proposal_participant_decisions WHERE organisation_id=$1 AND participant_id=$2", [organisationId, roster.items[0].id])).rows[0].terms_version, terms.version);
    const version = async () => (await plans.get(proposal.reference)).version;
    const act = async (share, participant, action) => proposalDelivery.manage(proposal.reference,
      { expectedVersion: await version(), participantId: participant.id, shareId: share.id, messageId: share.client_message_id, action }, owner, "journey-proposal-" + action);
    // Resend: a new email with the same link; the verified browser still opens it.
    const mails = sent.length;
    await act(shareB, roster.items[1], "resend");
    await drainProposals();
    assert.ok(sent.length > mails);
    assert.equal(linkFor(shareB, "/proposal"), linkB);
    const cookieB = await verify("/api/public/proposals", linkB);
    // Regenerate: the old link stops working and a new one arrives.
    [shareA, shareB] = await shares();
    await act(shareB, roster.items[1], "regenerate");
    await drainProposals();
    const renewed = (await shares()).filter(share => share.participant_id === roster.items[1].id).at(-1);
    const linkB2 = linkFor(renewed, "/proposal");
    assert.ok(linkB2 && linkB2 !== linkB);
    assert.notEqual((await post("/api/public/proposals/view", { link: linkB }, cookieB)).status, 200, "The replaced link is refused");
    assert.equal((await post("/api/public/proposals/request-code", { link: linkB2 })).status, 200);
    // Revoke: the link is refused at once.
    await act(renewed, roster.items[1], "revoke");
    assert.notEqual((await post("/api/public/proposals/request-code", { link: linkB2 })).status, 200);
    // Expiry: an expired link is refused even for a verified browser.
    await pool.query("UPDATE twe.proposal_shares SET created_at=now()-interval '3 days',expires_at=now()-interval '1 minute' WHERE organisation_id=$1 AND id=$2", [organisationId, shareA.id]);
    assert.notEqual((await post("/api/public/proposals/view", { link: linkA }, cookieA)).status, 200);

    // TRAVEL PACK: send, code, open, resend, revoke, expiry.
    const packBody = { schemaVersion: 1, trip: { title: "Journey pack", destination: "Kumasi", startDate: day(30), endDate: day(35), currency: "USD" },
      cover: { layout: "editorial", headline: "Journey pack", heroMediaId: null }, packDetails: { welcome: "Welcome" }, sections: [],
      closing: { visible: true, heading: "Ready", message: "Synthetic", action: "confirm" } };
    const pack = await plans.create({ sourceKind: "scratch", sourceId: null, stage: "pack", body: packBody }, editor, "journey-pack-create");
    const payments = new TravelPlanPayments(pool, organisationId);
    await payments.setTerms(pack.reference, { operationId: randomUUID(), expectedVersion: 0, currency: "USD", feeMinor: 10000, depositMinor: 5000 }, owner, "journey-pack-terms");
    await payments.record(pack.reference, { operationId: randomUUID(), expectedVersion: 1, amountMinor: 10000, receivedDate: day(-1), paymentReference: "SYNTHETIC-JOURNEY", note: null }, owner, "journey-pack-paid");
    await plans.approve(pack.reference, 1, owner, "journey-pack-approve");
    const packDelivery = new TravelPackDelivery(runtime, organisationId, "test", { enabled: true });
    await packDelivery.queue(pack.reference, { expectedVersion: 1, recipient: { name: "Journey Traveller", email: "journey-pack@example.invalid" }, documentAssignments: [] }, owner, "journey-pack-send");
    const packOutbox = createPackOutbox(runtime, organisationId, notification, linkConfig);
    const drainPacks = async () => { while (await deliverOnePack(packOutbox, sender)) { /* drain */ } };
    await drainPacks();
    const packShare = async () => (await pool.query("SELECT * FROM twe.travel_pack_shares WHERE organisation_id=$1 AND plan_id=$2 ORDER BY generation DESC LIMIT 1", [organisationId, pack.id])).rows[0];
    let share = await packShare();
    assert.equal(share.delivery_status, "sent");
    const packLink = linkFor(share, "/travel-pack");
    assert.ok(packLink, "The pack email carries the client link");
    assert.equal((await post("/api/public/travel-packs/view", { link: packLink })).status, 401);
    const packCookie = await verify("/api/public/travel-packs", packLink);
    const packOpened = await post("/api/public/travel-packs/view", { link: packLink }, packCookie);
    assert.equal(packOpened.status, 200);
    assert.equal(packOpened.body.data.pack.trip.title, "Journey pack");
    const packAct = async action => { const current = await packShare();
      return packDelivery.manage(pack.reference, { expectedVersion: (await plans.get(pack.reference)).version, shareId: current.id, messageId: current.client_message_id, action }, owner, "journey-pack-" + action); };
    const packMails = sent.length;
    await packAct("resend");
    await drainPacks();
    assert.ok(sent.length > packMails);
    assert.equal(linkFor(await packShare(), "/travel-pack"), packLink, "Resending keeps the same link");
    assert.equal((await post("/api/public/travel-packs/view", { link: packLink }, packCookie)).status, 200);
    // Expiry follows the trip: eight days after it ends the link is refused.
    share = await packShare();
    await pool.query(`UPDATE twe.travel_pack_shares SET created_at=now()-interval '40 days',trip_end_date=current_date-10,
      expires_at=((current_date-2)::timestamp AT TIME ZONE 'UTC') WHERE organisation_id=$1 AND id=$2`, [organisationId, share.id]);
    assert.notEqual((await post("/api/public/travel-packs/view", { link: packLink }, packCookie)).status, 200, "An expired pack link is refused");
    await pool.query(`UPDATE twe.travel_pack_shares SET trip_end_date=$3::date,expires_at=(($3::date+8)::timestamp AT TIME ZONE 'UTC') WHERE organisation_id=$1 AND id=$2`, [organisationId, share.id, day(35)]);
    assert.equal((await post("/api/public/travel-packs/view", { link: packLink }, packCookie)).status, 200);
    await packAct("revoke");
    assert.notEqual((await post("/api/public/travel-packs/view", { link: packLink }, packCookie)).status, 200, "A revoked pack link is refused");

    // FEEDBACK: send, open, respond, expiry, through the public routes.
    const feedback = new FeedbackRepository(runtime, organisationId, "test", { capabilities: feedbackCapabilities });
    const request = await feedback.createStandalone({ recipientName: "Journey Feedback", recipientEmail: "journey-feedback@example.invalid", tripLabel: "Journey weekend", tripEndDate: day(-2) }, editor, "journey-feedback");
    const feedbackOutbox = new FeedbackOutbox(runtime, organisationId, notification, { environment: "test", siteOrigin: "http://localhost:4328" }, feedbackCapabilities);
    while (await deliverOneFeedback(feedbackOutbox, sender)) { /* drain */ }
    const token = sent.map(mail => mail.text.match(/feedback#t=(\S+)/)?.[1]).filter(Boolean).map(decodeURIComponent).find(value => value.includes(request.id));
    assert.ok(token, "The feedback email carries its link");
    assert.equal((await post("/api/public/feedback/context", { token })).status, 200);
    const answer = { rating: 5, review: "Smooth from start to finish.", publishConsent: false, displayName: "initial", idempotencyKey: randomUUID() };
    assert.equal((await post("/api/public/feedback/submit", { token, feedback: answer })).status, 200);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.feedback_responses WHERE organisation_id=$1 AND request_id=$2", [organisationId, request.id])).rows[0].n, 1);
    await pool.query("UPDATE twe.feedback_requests SET sent_at=now()-interval '40 days',expires_at=now()-interval '1 minute' WHERE organisation_id=$1 AND id=$2", [organisationId, request.id]);
    assert.equal((await post("/api/public/feedback/context", { token })).status, 410, "An expired feedback link is refused");
    assert.equal((await post("/api/public/feedback/context", { token: token.slice(0, -2) + "xx" })).status, 410, "A tampered link is refused");

    // RESEND EVENTS: a sent email's event updates it; an unknown one is counted,
    // then acknowledged, and never matched to anything else.
    const events = new ResendDeliveryEvents(runtime, organisationId, "test");
    const providerId = (await pool.query("SELECT provider_id FROM twe.communication_messages WHERE organisation_id=$1 AND id=$2", [organisationId, shareA.client_message_id])).rows[0].provider_id;
    assert.ok(providerId, "The worker saved the provider's email ID");
    const delivered = { type: "email.delivered", created_at: new Date().toISOString(), data: { email_id: providerId } };
    assert.deepEqual(await events.record("evt_journey_delivered", delivered), { matched: true, duplicate: false });
    assert.equal((await pool.query("SELECT status FROM twe.communication_messages WHERE organisation_id=$1 AND id=$2", [organisationId, shareA.client_message_id])).rows[0].status, "delivered");
    const unknown = { type: "email.sent", created_at: new Date(Date.now() - 20 * 60_000).toISOString(), data: { email_id: "provider-unknown" } };
    assert.deepEqual(await events.record("evt_journey_unknown", unknown), { matched: false, duplicate: false });
    await events.unrecorded("evt_journey_unknown", unknown, false);
    await events.unrecorded("evt_journey_unknown", unknown, true);
    await events.unrecorded("evt_journey_unknown", unknown, false);
    const kept = (await pool.query("SELECT attempts,acknowledged_at IS NOT NULL AS acknowledged,provider_message_id,event_type FROM twe.webhook_unrecorded_events WHERE organisation_id=$1 AND provider_event_id=$2", [organisationId, "evt_journey_unknown"])).rows[0];
    assert.deepEqual(kept, { attempts: 3, acknowledged: true, provider_message_id: "provider-unknown", event_type: "email.sent" }, "Counted once per retry; acknowledgement is kept");

    // Nothing the client typed, and no link or code, reaches an audit record.
    const audit = JSON.stringify((await pool.query("SELECT * FROM twe.audit_records WHERE organisation_id=$1 AND created_at>now()-interval '10 minutes'", [organisationId])).rows);
    for (const secret of [linkA, packLink, token, "Smooth from start"]) assert.equal(audit.includes(secret), false);
  } finally {
    server.close();
    await client.query("RESET ROLE");
    client.release();
  }
}
