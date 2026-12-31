import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { TravelPlanRepository } from "../../src/travel-plans/repository.js";
import { TravelPlanPayments } from "../../src/travel-plans/payments.js";
import { TravelPackDelivery } from "../../src/travel-plans/pack-delivery.js";
import { FeedbackRepository } from "../../src/feedback/repository.js";
import { TripCloseout } from "../../src/travel-plans/closeout.js";
import { FeedbackOutbox, deliverOneFeedback } from "../../src/feedback/outbox.js";
import { createFeedbackCapabilities } from "../../src/feedback/capabilities.js";
import { WebsiteReviews } from "../../src/feedback/reviews.js";
import { ContentRepository } from "../../src/content/repository.js";
import { PublicationRepository, manifestDigest } from "../../src/content/publication.js";

// Post-trip feedback end to end, as the hosted API and worker role. Called
// from the isolated PostgreSQL drill after Home has been published.
export async function feedbackChecks({ pool, organisationId, otherOrg, staffId }) {
  const editor = { id: staffId, role: "editor", organisationId };
  const owner = { ...editor, role: "owner" };
  const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const plans = new TravelPlanRepository(pool, organisationId);
  const body = { schemaVersion: 1, trip: { title: "Feedback trip", destination: "Lisbon", startDate: day(-10), endDate: day(-4), currency: "USD" },
    cover: { layout: "editorial", headline: "Feedback trip", heroMediaId: null }, packDetails: { welcome: "Welcome" }, sections: [],
    closing: { visible: true, heading: "Ready", message: "Synthetic closing", action: "confirm" } };
  const plan = await plans.create({ sourceKind: "scratch", sourceId: null, stage: "pack", body }, editor, "feedback-create");
  const payments = new TravelPlanPayments(pool, organisationId);
  await payments.setTerms(plan.reference, { operationId: randomUUID(), expectedVersion: 0, currency: "USD", feeMinor: 10000, depositMinor: 5000 }, owner, "feedback-terms");
  await payments.record(plan.reference, { operationId: randomUUID(), expectedVersion: 1, amountMinor: 10000, receivedDate: day(-20), paymentReference: "SYNTHETIC-FEEDBACK", note: null }, owner, "feedback-payment");
  await plans.approve(plan.reference, 1, owner, "feedback-approve");
  await new TravelPackDelivery(pool, organisationId, "test", { enabled: true }).queue(plan.reference,
    { expectedVersion: 1, recipient: { name: "Ama Mensah", email: "ama-feedback@example.invalid" }, documentAssignments: [] }, owner, "feedback-pack");
  await pool.query("UPDATE twe.travel_pack_shares SET first_sent_at=now() WHERE organisation_id=$1 AND plan_id=$2", [organisationId, plan.id]);

  const client = await pool.connect();
  await client.query("SET ROLE twe_test_runtime");
  const query = (...args) => client.query(...args);
  const runtime = { query, connect: async () => ({ query, release() {} }) };
  try {
    const capabilities = createFeedbackCapabilities({ environment: "test", key: Buffer.alloc(32, 5) });
    const repo = new FeedbackRepository(runtime, organisationId, "test", { capabilities });
    const count = async (sql, values) => Number((await pool.query(sql, values)).rows[0].n);

    // Off by default; switching on never reaches trips that ended before.
    assert.equal((await repo.runSchedule()).created, 0);
    const settings = { enabled: true, requestDelayHours: 48, reminderIntervalDays: 7, maxReminders: 1, linkValidityDays: 30, followUpThreshold: 3, recipientStaffIds: [], expectedVersion: 0 };
    assert.equal((await repo.updateSettings(settings, owner, "feedback-settings")).version, 1);
    await assert.rejects(repo.updateSettings(settings, owner, "feedback-settings-stale"), { status: 409 });
    assert.equal((await repo.runSchedule()).created, 0, "Trips that ended before activation are never emailed");

    // Activated before the trip ended: one request, sent once.
    await pool.query("UPDATE twe.feedback_settings SET activated_at=now()-interval '30 days' WHERE organisation_id=$1", [organisationId]);
    const first = await repo.runSchedule();
    assert.equal(first.created, 1);
    assert.equal(first.sent, 1);
    const again = await repo.runSchedule();
    assert.equal(again.created + again.sent, 0, "No duplicates on rerun");
    const request = (await pool.query("SELECT *,trip_end_date::text AS trip_end_date FROM twe.feedback_requests WHERE organisation_id=$1 AND plan_id=$2", [organisationId, plan.id])).rows[0];
    assert.equal(request.status, "sent");
    assert.equal(request.recipient_email, "ama-feedback@example.invalid");
    assert.equal(await count("SELECT count(*) AS n FROM twe.communication_messages WHERE organisation_id=$1 AND business_record_type='feedback' AND business_record_id=$2", [organisationId, request.id]), 1);

    // Delivery goes to the test mailbox, once, with a working link.
    const sent = [];
    const sender = { async sendMessage(payload, key) { sent.push({ to: payload.to[0], key, subject: payload.subject, text: payload.text }); return "feedback-provider-" + sent.length; } };
    const outbox = new FeedbackOutbox(runtime, organisationId, { environment: "test", from: "Travel With Ease <hello@travelwitheasegh.com>", portalOrigin: "http://localhost:5188" },
      { environment: "test", siteOrigin: "http://localhost:4328" }, capabilities);
    while (await deliverOneFeedback(outbox, sender)) { /* drain */ }
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "testing@travelwitheasegh.com");
    const token = decodeURIComponent(sent[0].text.match(/feedback#t=(\S+)/)[1]);
    assert.equal(await count("SELECT count(*) AS n FROM twe.communication_messages WHERE organisation_id=$1 AND business_record_id=$2 AND status='sent'", [organisationId, request.id]), 1);

    // The link opens this request only, for this organisation only.
    assert.equal((await repo.contextForToken(request.id, token)).firstName, "Ama");
    await assert.rejects(repo.contextForToken(request.id, token.slice(0, -2) + "xx"), { status: 410 });
    await assert.rejects(new FeedbackRepository(runtime, otherOrg, "test", { capabilities }).contextForToken(request.id, token), { status: 410 });

    // Submit; a retry with the same key changes nothing.
    const answer = { rating: 2, review: "Lovely guides, slow transfers.", privateNote: "The driver was late on day two.", publishConsent: true, displayName: "initial", idempotencyKey: randomUUID() };
    await repo.submitWithToken(request.id, token, answer, "feedback-submit");
    await repo.submitWithToken(request.id, token, answer, "feedback-submit-retry");
    assert.equal(await count("SELECT count(*) AS n FROM twe.feedback_responses WHERE organisation_id=$1 AND request_id=$2", [organisationId, request.id]), 1);
    let detail = await repo.detail(request.id);
    assert.equal(detail.status, "submitted");
    assert.equal(detail.followUp, "follow_up", "Ratings at or below 3 need follow-up");
    assert.equal(detail.publication.status, "awaiting_approval");
    assert.equal(detail.publication.displayName, "Ama M.");
    assert.equal(detail.publication.live, false, "Nothing is published automatically");
    assert.equal((await repo.list({ view: "follow_up", limit: 50, offset: 0 })).total, 1);
    assert.equal((await repo.list({ view: "awaiting_approval", limit: 50, offset: 0 })).total, 1);
    const summary = await repo.summary();
    assert.equal(summary.averageRating, 2);
    assert.equal(summary.responseRate, 100);
    await assert.rejects(repo.act(request.id, "resend", editor, "feedback-resend"), { status: 409 });

    while (await deliverOneFeedback(outbox, sender)) { /* drain */ }
    assert.deepEqual(sent.slice(1).map(item => item.subject).sort(), ["[STAGING] Thank you, Ama", "[STAGING] Travel With Ease — Feedback needs follow-up"]);
    assert.ok(sent.every(item => item.to === "testing@travelwitheasegh.com"));
    assert.doesNotMatch(sent.find(item => item.subject.includes("follow-up")).text, /Ama|driver|transfers/, "Staff alerts carry no client words");

    // Corrections: removing consent withdraws; giving it again needs approval.
    await repo.submitWithToken(request.id, token, { rating: 5, review: "Better than I said.", publishConsent: false, displayName: "initial", idempotencyKey: randomUUID() }, "feedback-correct");
    assert.equal((await repo.detail(request.id)).publication.status, "withdrawn");
    await repo.submitWithToken(request.id, token, { rating: 5, review: "Wonderful trip to Lisbon.", publishConsent: true, displayName: "first_name", idempotencyKey: randomUUID() }, "feedback-consent");
    detail = await repo.detail(request.id);
    assert.equal(detail.publication.status, "awaiting_approval");
    assert.equal(detail.publication.displayName, "Ama");
    assert.equal(detail.versions.length, 3);
    assert.equal(sent.length, 3, "Thank-you and staff alerts go once, on the first answer");

    // Approval publishes this review only.
    const publication = new PublicationRepository(runtime, { environment: "test", organisationId, sourceSha: "a".repeat(40) });
    const reviews = new WebsiteReviews({ pool: runtime, organisationId, environment: "test", content: new ContentRepository(runtime, organisationId), publication });
    await reviews.publishFeedback(request.id, owner, "feedback-publish");
    const job = await publication.claim();
    const published = job.manifest.pages.find(item => item.slug === "home").body.reviews[0];
    assert.equal(published.feedbackId, request.id);
    assert.equal(published.fullReview, "Wonderful trip to Lisbon.");
    assert.equal(published.displayName, "Ama");
    assert.equal(published.destination, "Lisbon");
    await publication.confirm(job.id, job.build_token, "synthetic-feedback-review", manifestDigest(job.manifest));
    detail = await repo.detail(request.id);
    assert.equal(detail.publication.status, "published");
    assert.equal(detail.publication.live, true);
    await assert.rejects(reviews.update((await reviews.list()).reviews[0].key, { fullReview: "Edited by staff" }, owner, "feedback-edit"), { status: 409 });

    // A later correction is flagged; the website keeps the approved wording.
    await repo.submitWithToken(request.id, token, { rating: 4, review: "Changed my mind a little.", publishConsent: true, displayName: "first_name", idempotencyKey: randomUUID() }, "feedback-correct-live");
    detail = await repo.detail(request.id);
    assert.equal(detail.publication.status, "awaiting_approval");
    assert.equal(detail.publication.outdated, true);
    await repo.withdrawWithToken(request.id, token, "feedback-withdraw");
    assert.equal((await repo.detail(request.id)).publication.needsRemoval, true);
    await assert.rejects(reviews.publishFeedback(request.id, owner, "feedback-publish-withdrawn"), { status: 409 });
    await reviews.unpublishFeedback(request.id, owner, "feedback-unpublish");
    const removal = await publication.claim();
    assert.equal(removal.manifest.pages.find(item => item.slug === "home").body.reviews.some(review => review.feedbackId === request.id), false);
    await publication.confirm(removal.id, removal.build_token, "synthetic-feedback-removal", manifestDigest(removal.manifest));
    assert.equal((await repo.detail(request.id)).publication.live, false);

    // Standalone requests: no duplicates, ended trips only, cancellable.
    const standalone = { recipientName: "Kofi Boateng", recipientEmail: "Kofi@Example.invalid", tripLabel: "Accra weekend", tripEndDate: day(-2) };
    const created = await repo.createStandalone(standalone, editor, "feedback-standalone");
    assert.equal(created.status, "sent");
    assert.equal(created.recipientEmail, "kofi@example.invalid");
    await assert.rejects(repo.createStandalone({ ...standalone, tripLabel: "accra WEEKEND" }, editor, "feedback-standalone-again"), { status: 409 });
    await assert.rejects(repo.createStandalone({ ...standalone, tripEndDate: day(3) }, editor, "feedback-standalone-future"), { status: 400 });
    await repo.act(created.id, "cancel", editor, "feedback-standalone-cancel");
    assert.equal(await count("SELECT count(*) AS n FROM twe.feedback_outbox WHERE organisation_id=$1 AND request_id=$2 AND delivery_status='cancelled'", [organisationId, created.id]), 1);

    // Cancelling the trip stops pending requests but keeps answers.
    await pool.query(`INSERT INTO twe.feedback_requests(id,organisation_id,environment,plan_id,source,recipient_email,recipient_name,trip_label,trip_end_date,status,due_at)
      VALUES($1,$2,'test',$3,'automatic','second@example.invalid','Second Traveller','Feedback trip',$4,'scheduled',now()+interval '1 day')`, [randomUUID(), organisationId, plan.id, day(-4)]);
    const closeout = new TripCloseout(pool, organisationId, "test");
    const planVersion = async () => (await pool.query("SELECT version FROM twe.travel_plans WHERE id=$1", [plan.id])).rows[0].version;
    await closeout.cancel(plan.reference, { expectedVersion: await planVersion(), idempotencyKey: randomUUID(), reason: "Synthetic cancellation",
      // The drill's pack email is still queued, which blocks cancelling unless overridden in writing.
      overrides: [{ item: "pack_delivery", reason: "Synthetic: the client asked us to stop" }] }, owner, "feedback-trip-cancel");
    assert.deepEqual((await pool.query("SELECT recipient_email,status FROM twe.feedback_requests WHERE organisation_id=$1 AND plan_id=$2 ORDER BY recipient_email", [organisationId, plan.id])).rows,
      [{ recipient_email: "ama-feedback@example.invalid", status: "submitted" }, { recipient_email: "second@example.invalid", status: "cancelled" }]);
    assert.equal((await repo.runSchedule()).created, 0);
    const panel = await repo.planRecipients(plan.id);
    assert.equal(panel.cancelled, true);
    await assert.rejects(repo.sendForPlan(plan.id, "second@example.invalid", editor, "feedback-send-cancelled"), { status: 409 });
    await closeout.restore(plan.reference, { expectedVersion: await planVersion(), idempotencyKey: randomUUID(), reason: "Synthetic restore" }, owner, "feedback-trip-restore");

    // Private notes go after 24 months, unless follow-up is still open.
    await pool.query("UPDATE twe.feedback_responses SET submitted_at=now()-interval '25 months' WHERE organisation_id=$1 AND request_id=$2", [organisationId, request.id]);
    assert.equal((await repo.retention()).purged, 0);
    await repo.addFollowUp(request.id, { status: "resolved", note: "Called Ama, refunded the transfer." }, owner, "feedback-resolved");
    assert.equal((await repo.retention()).purged, 1);
    detail = await repo.detail(request.id);
    assert.equal(detail.versions.at(-1).privateNote, null);
    assert.ok(detail.versions.at(-1).privateNotePurgedAt);
    assert.equal(detail.followUps[0].status, "resolved");
  } finally {
    await client.query("RESET ROLE");
    client.release();
  }
}
