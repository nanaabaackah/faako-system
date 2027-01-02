import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { TravelPlanRepository } from "../../src/travel-plans/repository.js";
import { TravelPlanPayments } from "../../src/travel-plans/payments.js";
import { TripCloseout } from "../../src/travel-plans/closeout.js";
import { tripLifecycle } from "../../src/travel-plans/lifecycle.js";
import { FeedbackRepository } from "../../src/feedback/repository.js";
import { feedbackStaffRoutes } from "../../src/feedback/routes.js";
import express from "express";
import { once } from "node:events";

// Trip lifecycle and closeout against the real schema, as the restricted
// runtime role. Dates are relative to today (UTC) so the boundaries are the
// ones the hosted service sees.
// Shared fixtures: the restricted runtime role, plans with dates relative to
// today (UTC), and pack email rows.
async function setup({ pool, organisationId, staffId }) {
  const owner = { id: staffId, role: "owner", organisationId };
  const editor = { ...owner, role: "editor" };
  const client = await pool.connect();
  await client.query("SET ROLE twe_test_runtime");
  const query = (...args) => client.query(...args);
  const runtime = { query, connect: async () => ({ query, release() {} }) };
  const repository = new TravelPlanRepository(runtime, organisationId);
  const payments = new TravelPlanPayments(runtime, organisationId);
  const closeout = new TripCloseout(runtime, organisationId, "test");
  const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const body = (title, startDate, endDate) => ({ schemaVersion: 1, trip: { title, destination: "Kumasi", startDate, endDate, currency: "GHS" },
    cover: { layout: "editorial", headline: title, heroMediaId: null }, sections: [], closing: { visible: false, heading: "Closing", message: "Thanks", action: "none" } });
  const plan = async (title, start, end, { stage = "pack", status = "approved" } = {}) => {
    const created = await repository.create({ sourceKind: "scratch", sourceId: null, stage, body: body(title, day(start), day(end)) }, editor, "closeout-create");
    if (status !== "draft") await pool.query("UPDATE twe.travel_plans SET status=$2,approved_revision_id=draft_revision_id WHERE id=$1", [created.id, status]);
    return created;
  };
  const share = async (target, email, deliveryStatus, revoked = false) => {
    const messages = [randomUUID(), randomUUID()];
    for (const id of messages) await pool.query(`INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,recipient_name,template_key,subject,status)
      VALUES($1,$2,'test','travel_plan',$3,$4,'Closeout Traveller','travel-pack','Your travel pack','queued')`, [id, organisationId, target.id, email]);
    await pool.query(`INSERT INTO twe.travel_pack_shares(id,organisation_id,plan_id,revision_id,environment,recipient_email,recipient_name,generation,trip_end_date,expires_at,created_at,created_by,revoked_at,client_message_id,staff_message_id,delivery_status)
      SELECT $1,organisation_id,id,approved_revision_id,'test',$2,'Closeout Traveller',1,end_date,((end_date+8)::timestamp AT TIME ZONE 'UTC'),now()-interval '30 days',$3,
        CASE WHEN $4 THEN now() END,$5,$6,$7 FROM twe.travel_plans WHERE id=$8`, [randomUUID(), email, staffId, revoked, messages[0], messages[1], deliveryStatus, target.id]);
  };
  const byKey = list => Object.fromEntries(list.items.map(item => [item.item, item]));
  const release = async () => { await client.query("RESET ROLE"); client.release(); };
  return { owner, editor, query, runtime, repository, payments, closeout, day, plan, share, byKey, release };
}

export async function closeoutChecks({ pool, organisationId, otherOrg, staffId }) {
  const { owner, editor, query, runtime, repository, payments, closeout, day, plan, share: shareFor, byKey, release } = await setup({ pool, organisationId, staffId });
  const rejects = (sql, values, pattern) => assert.rejects(pool.query(sql, values), pattern);
  try {
    const before = await repository.summary();

    // Lifecycle from dates and the new columns; SQL and JavaScript agree.
    const draft = await plan("Closeout draft", -10, -5, { status: "draft" });
    const upcoming = await plan("Closeout upcoming", 10, 15);
    const inProgress = await plan("Closeout in progress", -1, 1);
    const lastDay = await plan("Closeout last day", -3, 0, { status: "delivered" });
    const ended = await plan("Closeout ended yesterday", -6, -1, { status: "delivered" });
    const overdue = await plan("Closeout overdue", -25, -20, { status: "delivered" });
    const held = await plan("Closeout held", -25, -20);
    const completed = await plan("Closeout completed", -25, -20);
    const cancelled = await plan("Closeout cancelled", -25, -20);
    const linked = await plan("Closeout linked proposal", -25, -20, { stage: "proposal", status: "accepted" });
    await pool.query("UPDATE twe.travel_plans SET auto_complete_not_before=now()+interval '10 days' WHERE id=$1", [held.id]);
    await pool.query("UPDATE twe.travel_plans SET completed_at=now(),completion_method='manual',completed_by=$2 WHERE id=$1", [completed.id, staffId]);
    await pool.query("UPDATE twe.travel_plans SET cancelled_at=now(),cancelled_by=$2,cancellation_reason='Client postponed' WHERE id=$1", [cancelled.id, staffId]);
    await pool.query("UPDATE twe.travel_plans SET related_pack_id=$2 WHERE id=$1", [linked.id, overdue.id]);
    const expected = new Map([[draft, "planning"], [upcoming, "upcoming"], [inProgress, "in_progress"], [lastDay, "in_progress"], [ended, "awaiting_closeout"],
      [overdue, "awaiting_closeout"], [held, "awaiting_closeout"], [completed, "completed"], [cancelled, "cancelled"], [linked, "planning"]]);
    const listed = new Map((await repository.list({ limit: 100 })).map(row => [row.reference, row]));
    for (const [created, lifecycle] of expected) {
      const row = listed.get(created.reference);
      assert.equal(row.lifecycle, lifecycle, created.reference);
      assert.equal(tripLifecycle(row), lifecycle, "JavaScript matches SQL for " + created.reference);
    }
    assert.deepEqual([...expected.keys()].filter(item => listed.get(item.reference).closeout_overdue).map(item => item.reference), [overdue.reference],
      "Overdue only past the automatic date; a reopen hold waits");
    assert.equal(listed.get(upcoming.reference).auto_complete_at instanceof Date, true);
    assert.equal(listed.get(completed.reference).auto_complete_at, null, "Closed trips have no automatic date");
    assert.equal(listed.get(draft.reference).auto_complete_at, null, "Plans that are not trips have none");

    // Filters and counts.
    const awaiting = (await repository.list({ lifecycle: "awaiting_closeout", limit: 100 })).map(row => row.reference);
    for (const item of [ended, overdue, held]) assert.ok(awaiting.includes(item.reference));
    for (const item of [draft, upcoming, completed, cancelled]) assert.equal(awaiting.includes(item.reference), false);
    const mine = new Set([...expected.keys()].map(item => item.reference));
    assert.deepEqual((await repository.list({ overdue: true, limit: 100 })).filter(row => mine.has(row.reference)).map(row => row.reference), [overdue.reference]);
    // The CMS Trips tab: confirmed trips only, completed and cancelled included.
    const trips = new Set((await repository.list({ trips: true, limit: 100 })).map(row => row.reference));
    assert.deepEqual([...expected.keys()].filter(item => trips.has(item.reference)).map(item => item.reference),
      [upcoming, inProgress, lastDay, ended, overdue, held, completed, cancelled].map(item => item.reference), "Drafts and proposals with a pack are not trips");
    const after = await repository.summary();
    const delta = key => after.lifecycle[key] - before.lifecycle[key];
    assert.deepEqual([delta("planning"), delta("upcoming"), delta("in_progress"), delta("awaiting_closeout"), delta("completed"), delta("cancelled"), delta("overdue")], [2, 1, 2, 3, 1, 1, 1]);
    const attention = await repository.attention({ limit: 50 });
    const closeoutRefs = attention.closeout.items.map(item => item.reference);
    assert.ok(closeoutRefs.indexOf(overdue.reference) < closeoutRefs.indexOf(ended.reference), "Overdue trips come first");
    assert.equal(attention.closeout.items.find(item => item.reference === overdue.reference).overdue, true);

    // The Owner's setting moves the automatic date for this environment only.
    await pool.query("INSERT INTO twe.trip_closeout_settings(organisation_id,environment,auto_complete_days) VALUES($1,'staging',1)", [organisationId]);
    assert.equal((await repository.list({ overdue: true, limit: 100 })).some(row => row.reference === ended.reference), false, "Another environment's setting is ignored");
    await pool.query("INSERT INTO twe.trip_closeout_settings(organisation_id,environment,auto_complete_days) VALUES($1,'test',30)", [organisationId]);
    assert.equal((await repository.list({ overdue: true, limit: 100 })).some(row => row.reference === overdue.reference), false, "30 days: not overdue yet");
    assert.equal((await closeout.checklist(overdue.reference, owner)).autoCompleteDays, 30);
    await pool.query("DELETE FROM twe.trip_closeout_settings WHERE organisation_id=$1", [organisationId]);

    // A clean trip has nothing blocking and nothing to warn about.
    const clean = await closeout.checklist(ended.reference, owner);
    assert.deepEqual([clean.lifecycle, clean.blocking, clean.warnings, clean.canManage], ["awaiting_closeout", 0, 0, true]);
    assert.deepEqual([clean.reference, clean.stage, clean.version], [ended.reference, "pack", ended.version], "The CMS sends this version back");
    assert.deepEqual(clean.items.map(item => item.item), ["credit", "amendment", "linked_proposal", "pack_delivery", "balance", "feedback", "review", "follow_up", "enquiry_correction"]);
    assert.equal((await closeout.checklist(ended.reference, editor)).canManage, false, "Other staff see the list only");

    // Money: credit blocks, a balance only warns.
    await payments.setTerms(ended.reference, { operationId: randomUUID(), expectedVersion: 0, currency: "GHS", feeMinor: 200000, depositMinor: 100000 }, owner, "closeout-terms");
    await payments.record(ended.reference, { operationId: randomUUID(), expectedVersion: 1, amountMinor: 120000, receivedDate: day(-30), paymentReference: null, note: null }, owner, "closeout-pay");
    let state = await closeout.checklist(ended.reference, owner);
    assert.deepEqual([byKey(state).balance.state, byKey(state).balance.amountMinor, byKey(state).credit.state, state.blocking], ["warning", 80000, "ok", 0]);
    await payments.record(ended.reference, { operationId: randomUUID(), expectedVersion: 1, amountMinor: 100000, receivedDate: day(-29), paymentReference: null, note: "Paid twice", confirmOverpayment: true }, owner, "closeout-over");
    state = await closeout.checklist(ended.reference, owner);
    assert.deepEqual([byKey(state).credit.state, byKey(state).credit.amountMinor, byKey(state).balance.state, state.blocking], ["blocking", 20000, "ok", 1]);

    // An update in progress, and a group proposal not yet applied, block.
    const revision = randomUUID();
    await pool.query(`INSERT INTO twe.travel_plan_revisions(id,organisation_id,plan_id,version,stage,body,created_by)
      SELECT $1,organisation_id,id,version+1,stage,(SELECT body FROM twe.travel_plan_revisions r WHERE r.id=p.draft_revision_id),$2 FROM twe.travel_plans p WHERE id=$3`, [revision, staffId, overdue.id]);
    await pool.query("UPDATE twe.travel_plans SET draft_revision_id=$2,version=version+1,amendment_status='ready_for_review',amendment_base_revision_id=approved_revision_id WHERE id=$1", [overdue.id, revision]);
    state = await closeout.checklist(overdue.reference, owner);
    assert.deepEqual([byKey(state).amendment.state, byKey(state).linked_proposal.state, byKey(state).linked_proposal.reference], ["blocking", "blocking", linked.reference]);
    await pool.query("UPDATE twe.travel_plans SET applied_proposal_id=$2,applied_proposal_revision_id=(SELECT approved_revision_id FROM twe.travel_plans WHERE id=$2) WHERE id=$1", [overdue.id, linked.id]);
    assert.equal(byKey(await closeout.checklist(overdue.reference, owner)).linked_proposal.state, "ok", "An applied proposal is finished");

    // Pack emails still sending block; sent or revoked ones don't.
    const share = (email, deliveryStatus, revoked) => shareFor(held, email, deliveryStatus, revoked);
    await share("closeout-sent@example.invalid", "sent");
    await share("closeout-revoked@example.invalid", "pending", true);
    assert.equal(byKey(await closeout.checklist(held.reference, owner)).pack_delivery.state, "ok");
    await share("closeout-pending@example.invalid", "pending");
    state = await closeout.checklist(held.reference, owner);
    assert.deepEqual([byKey(state).pack_delivery.state, byKey(state).pack_delivery.count], ["blocking", 1]);

    // Feedback, reviews, follow-ups and enquiry corrections only warn.
    const request = async (email, status) => {
      const id = randomUUID();
      await pool.query(`INSERT INTO twe.feedback_requests(id,organisation_id,environment,plan_id,source,recipient_email,recipient_name,trip_label,trip_end_date,status,due_at,submitted_at,created_by)
        VALUES($1,$2,'test',$3,'manual',$4,'Closeout Traveller','Closeout ended',$5,$6,now(),CASE WHEN $6='submitted' THEN now() END,$7)`, [id, organisationId, ended.id, email, day(-1), status, staffId]);
      return id;
    };
    await request("closeout-waiting@example.invalid", "scheduled");
    const answered = await request("closeout-answered@example.invalid", "submitted");
    const response = randomUUID();
    await pool.query("INSERT INTO twe.feedback_responses(id,organisation_id,request_id,version,rating,review,publish_consent,idempotency_key,submitted_via) VALUES($1,$2,$3,1,5,'Lovely trip',true,$4,'link')",
      [response, organisationId, answered, randomUUID()]);
    await pool.query("INSERT INTO twe.review_publications(id,organisation_id,environment,request_id,response_id,display_name) VALUES($1,$2,'test',$3,$4,'A.')", [randomUUID(), organisationId, answered, response]);
    await pool.query("INSERT INTO twe.feedback_followups(id,organisation_id,request_id,status,actor_id) VALUES($1,$2,$3,'follow_up',$4)", [randomUUID(), organisationId, answered, staffId]);
    const enquiry = randomUUID();
    await pool.query(`INSERT INTO twe.enquiries(id,organisation_id,kind,status,contact,details,notice_at) VALUES($1,$2,'personalised','new',$3,'{}',now())`,
      [enquiry, organisationId, { name: "Closeout Enquirer", email: "closeout-enquirer@example.invalid" }]);
    await pool.query("UPDATE twe.travel_plans SET source_kind='enquiry',source_enquiry_id=$2 WHERE id=$1", [ended.id, enquiry]);
    await pool.query(`INSERT INTO twe.enquiry_correction_requests(id,organisation_id,enquiry_id,base_version,base_fingerprint,changes,reason,requested_by)
      VALUES($1,$2,$3,0,$4,'{}',  'Fix the dates',$5)`, [randomUUID(), organisationId, enquiry, "a".repeat(64), staffId]);
    state = await closeout.checklist(ended.reference, owner);
    assert.deepEqual(["feedback", "review", "follow_up", "enquiry_correction"].map(key => [byKey(state)[key].state, byKey(state)[key].count]),
      [["warning", 1], ["warning", 1], ["warning", 1], ["warning", 1]]);
    assert.equal(byKey(state).feedback.total, 2);
    assert.equal(state.blocking, 1, "Warnings never add to the blocking count");

    // Another organisation sees none of it.
    await assert.rejects(new TripCloseout(runtime, otherOrg, "test").checklist(ended.reference, { ...owner, organisationId: otherOrg }), { status: 404 });

    // The database keeps completion consistent whatever the caller does.
    await rejects("UPDATE twe.travel_plans SET completion_method='manual',completed_by=$2 WHERE id=$1", [upcoming.id, staffId], /travel_plans_completion_pair/);
    await rejects("UPDATE twe.travel_plans SET completed_at=now(),completion_method='manual' WHERE id=$1", [upcoming.id], /travel_plans_completion_actor/);
    await rejects("UPDATE twe.travel_plans SET completed_at=now(),completion_method='auto',completed_by=$2 WHERE id=$1", [upcoming.id, staffId], /travel_plans_completion_actor/);
    await rejects("UPDATE twe.travel_plans SET completion_note='Done' WHERE id=$1", [upcoming.id], /travel_plans_completion_note_scope/);
    await rejects("UPDATE twe.travel_plans SET cancellation_reason='Weather' WHERE id=$1", [upcoming.id], /travel_plans_cancellation_reason_scope/);
    await rejects("UPDATE twe.travel_plans SET cancelled_at=now(),cancelled_by=$2 WHERE id=$1", [completed.id, staffId], /travel_plans_completed_or_cancelled/);
    await rejects("UPDATE twe.travel_plans SET status='completed' WHERE id=$1", [upcoming.id], /check/i);
    const event = (fields) => pool.query(`INSERT INTO twe.travel_plan_closeout_events(id,organisation_id,plan_id,event,method,actor_id,reason,overrides,idempotency_key,request_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'closeout-event')`, [randomUUID(), organisationId, completed.id, fields.event || "trip_completed", fields.method || "manual",
      fields.actor === undefined ? staffId : fields.actor, fields.reason || null, JSON.stringify(fields.overrides || []), fields.key === undefined ? randomUUID() : fields.key]);
    await assert.rejects(event({ method: "auto" }), /check/i, "An automatic event has no person");
    await assert.rejects(event({ actor: null }), /check/i, "A manual event names who");
    await assert.rejects(event({ key: null }), /check/i, "A manual event is keyed for replay");
    await assert.rejects(event({ event: "trip_reopened" }), /check/i, "Reopening needs a reason");
    await assert.rejects(event({ method: "auto", actor: null, key: null, event: "trip_reopened", reason: "No" }), /check/i, "Only completion is automatic");
    await assert.rejects(event({ overrides: { item: "credit" } }), /check/i);
    await event({ method: "auto", actor: null, key: null });
    const key = randomUUID();
    await event({ key, overrides: [{ item: "credit", reason: "Client agreed to keep it as credit" }] });
    await assert.rejects(event({ key }), /duplicate key/, "One event per idempotency key");
    await assert.rejects(query("UPDATE twe.travel_plan_closeout_events SET note='x' WHERE plan_id=$1", [completed.id]), /permission denied|append-only/);
    await assert.rejects(pool.query("DELETE FROM twe.travel_plan_closeout_events WHERE plan_id=$1", [completed.id]), /append-only/);
    const events = await closeout.checklist(completed.reference, owner);
    assert.deepEqual(events.events.map(item => [item.method, item.actorName === null]).sort(), [["auto", true], ["manual", false]]);
    assert.deepEqual(events.events.find(item => item.method === "manual").overrides, [{ item: "credit", reason: "Client agreed to keep it as credit" }]);
    assert.equal(events.completion.method, "manual");
    assert.ok(events.completion.by);
  } finally { await release(); }
}

// Completing, reopening, cancelling and restoring, as the runtime role.
export async function closeoutActionChecks({ pool, organisationId, otherOrg, staffId }) {
  const { owner, editor, runtime, repository, payments, closeout, day, plan, share, byKey, release } = await setup({ pool, organisationId, staffId });
  const row = async created => (await pool.query("SELECT * ,end_date::text AS end_text FROM twe.travel_plans WHERE id=$1", [created.id])).rows[0];
  const change = async (created, extra = {}) => ({ expectedVersion: (await row(created)).version, idempotencyKey: randomUUID(), ...extra });
  const count = async (sql, values) => (await pool.query(sql, values)).rows[0].n;
  const audits = (created, action) => count("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND record_id=$2 AND action=$3", [organisationId, created.id, action]);
  try {
    // Only an Owner or Superadmin decides, and only in their organisation.
    const trip = await plan("Action finished trip", -25, -20, { status: "delivered" });
    await assert.rejects(closeout.complete(trip.reference, await change(trip), editor, "closeout-editor"), { status: 403 });
    await assert.rejects(closeout.complete(trip.reference, await change(trip), { ...owner, organisationId: otherOrg }, "closeout-foreign"), { status: 403 });
    assert.equal((await closeout.checklist(trip.reference, editor)).canManage, false);
    await assert.rejects(closeout.complete(trip.reference, { ...await change(trip), expectedVersion: (await row(trip)).version + 1 }, owner, "closeout-stale"), /changed\. Reload/);
    await assert.rejects(closeout.complete(trip.reference, { ...await change(trip), earlyReason: "Flew home" }, owner, "closeout-not-early"), { status: 400 });

    // Credit blocks until it is resolved or overridden in writing.
    await payments.setTerms(trip.reference, { operationId: randomUUID(), expectedVersion: 0, currency: "GHS", feeMinor: 100000, depositMinor: 50000 }, owner, "closeout-terms");
    await payments.record(trip.reference, { operationId: randomUUID(), expectedVersion: 1, amountMinor: 150000, receivedDate: day(-40), paymentReference: null, note: "Paid twice", confirmOverpayment: true }, owner, "closeout-over");
    await assert.rejects(closeout.complete(trip.reference, await change(trip), owner, "closeout-blocked"), error => error.status === 409 && /Client credit resolved/.test(error.message));
    await assert.rejects(closeout.complete(trip.reference, await change(trip, { overrides: [{ item: "pack_delivery", reason: "Nothing pending" }] }), owner, "closeout-stale-override"), /checklist changed/);
    const before = await row(trip);
    const input = await change(trip, { note: "Lovely trip", overrides: [{ item: "credit", reason: "Client keeps the credit for the next trip" }] });
    const done = await closeout.complete(trip.reference, input, owner, "closeout-done");
    assert.deepEqual([done.replayed, done.lifecycle, done.completion.method, done.completion.note, Boolean(done.completion.by)], [false, "completed", "manual", "Lovely trip", true]);
    assert.deepEqual(done.events[0].overrides, [{ item: "credit", reason: "Client keeps the credit for the next trip" }]);
    assert.deepEqual([await audits(trip, "travel_plan.trip_completed"), await audits(trip, "travel_plan.closeout_overridden")], [1, 1]);

    // A retry is safe; the same key can't be reused for different words.
    const again = await closeout.complete(trip.reference, input, owner, "closeout-replay");
    assert.equal(again.replayed, true);
    assert.equal(await count("SELECT count(*)::int AS n FROM twe.travel_plan_closeout_events WHERE plan_id=$1 AND idempotency_key=$2", [trip.id, input.idempotencyKey]), 1);
    await assert.rejects(closeout.complete(trip.reference, { ...input, note: "Different" }, owner, "closeout-reuse"), /already used/);
    await assert.rejects(closeout.complete(trip.reference, await change(trip), owner, "closeout-twice"), /already completed/);

    // Completion changes no dates, status or revision, so feedback, pack links
    // and the retention clock don't move.
    const after = await row(trip);
    assert.deepEqual([after.end_text, after.start_date, after.status, after.approved_revision_id, after.version], [before.end_text, before.start_date, before.status, before.approved_revision_id, before.version]);

    // Read-only, except money and link management.
    await assert.rejects(repository.startAmendment(trip.reference, after.version, owner, "closeout-amend"), /completed\. Reopen/);
    await assert.rejects(repository.setGroupTrip(trip.reference, true, editor, "closeout-group"), /completed\. Reopen/);
    const saved = (await pool.query("SELECT body FROM twe.travel_plan_revisions WHERE id=$1", [after.draft_revision_id])).rows[0].body;
    await assert.rejects(repository.save(trip.reference, saved, after.version, editor, "closeout-save"), /completed\. Reopen/);
    await assert.rejects(payments.setTerms(trip.reference, { operationId: randomUUID(), expectedVersion: 1, currency: "GHS", feeMinor: 150000, depositMinor: 50000 }, owner, "closeout-terms-after"), /completed\. Reopen/);
    const refunded = await payments.record(trip.reference, { operationId: randomUUID(), expectedVersion: 1, amountMinor: 50000, receivedDate: day(-1), paymentReference: "SYNTHETIC-REFUND", note: "Refunded the credit" }, owner, "closeout-refund", "refund");
    assert.equal(refunded.overpaidMinor, 0, "Refunds still work after completion");

    // Reopening needs a reason and holds automatic completion off.
    await assert.rejects(closeout.reopen(trip.reference, await change(trip, { reason: "Client queried an invoice" }), editor, "closeout-reopen-editor"), { status: 403 });
    await assert.rejects(closeout.reopen(trip.reference, await change(trip), owner, "closeout-reopen-noreason"), error => error.name === "ZodError");
    const reopened = await closeout.reopen(trip.reference, await change(trip, { reason: "Client queried an invoice" }), owner, "closeout-reopen");
    assert.deepEqual([reopened.lifecycle, reopened.completion, reopened.overdue], ["awaiting_closeout", null, false]);
    const held = await row(trip);
    assert.ok(Math.abs(held.auto_complete_not_before - Date.now() - 30 * 86_400_000) < 60_000, "Held for 30 days");
    assert.equal(held.completion_note, null);
    assert.deepEqual(reopened.events.map(item => item.event), ["trip_reopened", "trip_completed"], "History keeps both");
    assert.equal(reopened.events[0].reason, "Client queried an invoice");
    await assert.rejects(closeout.reopen(trip.reference, await change(trip, { reason: "Again" }), owner, "closeout-reopen-twice"), /Only a completed trip/);

    // Early completion needs a reason; a trip that hasn't started can't complete.
    const travelling = await plan("Action travelling", -2, 2);
    await assert.rejects(closeout.complete(travelling.reference, await change(travelling), owner, "closeout-early-noreason"), /ended early/);
    const early = await closeout.complete(travelling.reference, await change(travelling, { earlyReason: "Client flew home on day three" }), owner, "closeout-early");
    assert.deepEqual([early.lifecycle, early.events[0].reason], ["completed", "Client flew home on day three"]);
    const future = await plan("Action future", 5, 9);
    await assert.rejects(closeout.complete(future.reference, await change(future, { earlyReason: "No" }), owner, "closeout-future"), /hasn't started/);
    const draft = await plan("Action draft", -9, -5, { status: "draft" });
    await assert.rejects(closeout.complete(draft.reference, await change(draft), owner, "closeout-draft"), /approved or delivered/);

    // Cancelling needs a reason, checks credit and sending emails, and still
    // stops feedback. Open updates don't block a cancellation.
    const cancelling = await plan("Action cancelling", 3, 8);
    await share(cancelling, "cancel-pending@example.invalid", "pending");
    await pool.query(`INSERT INTO twe.feedback_requests(id,organisation_id,environment,plan_id,source,recipient_email,recipient_name,trip_label,trip_end_date,status,due_at)
      VALUES($1,$2,'test',$3,'automatic','cancel-feedback@example.invalid','Cancel Traveller','Action cancelling',$4,'scheduled',now()+interval '10 days')`, [randomUUID(), organisationId, cancelling.id, day(8)]);
    await assert.rejects(closeout.cancel(cancelling.reference, await change(cancelling), owner, "closeout-cancel-noreason"), error => error.name === "ZodError");
    await assert.rejects(closeout.cancel(cancelling.reference, await change(cancelling, { reason: "Client postponed" }), editor, "closeout-cancel-editor"), { status: 403 });
    await assert.rejects(closeout.cancel(cancelling.reference, await change(cancelling, { reason: "Client postponed" }), owner, "closeout-cancel-blocked"), /Travel pack emails sent/);
    await assert.rejects(closeout.cancel(cancelling.reference, await change(cancelling, { reason: "Client postponed", overrides: [{ item: "amendment", reason: "x" }] }), owner, "closeout-cancel-wrong"), /checklist changed/);
    const cancelled = await closeout.cancel(cancelling.reference, await change(cancelling, { reason: "Client postponed", overrides: [{ item: "pack_delivery", reason: "Client asked us to stop" }] }), owner, "closeout-cancel");
    assert.deepEqual([cancelled.lifecycle, cancelled.cancellation.reason, Boolean(cancelled.cancellation.by)], ["cancelled", "Client postponed", true]);
    assert.equal(await count("SELECT count(*)::int AS n FROM twe.feedback_requests WHERE plan_id=$1 AND status='cancelled'", [cancelling.id]), 1);
    assert.equal(await audits(cancelling, "travel_plan.trip_cancelled"), 1);
    await assert.rejects(closeout.complete(cancelling.reference, await change(cancelling), owner, "closeout-complete-cancelled"), /Restore it first/);
    await assert.rejects(closeout.restore(cancelling.reference, await change(cancelling), owner, "closeout-restore-noreason"), error => error.name === "ZodError");
    const restored = await closeout.restore(cancelling.reference, await change(cancelling, { reason: "Trip is going ahead" }), owner, "closeout-restore");
    assert.deepEqual([restored.lifecycle, restored.cancellation], ["upcoming", null]);
    assert.equal((await row(cancelling)).cancellation_reason, null);
    await assert.rejects(closeout.cancel(travelling.reference, await change(travelling, { reason: "x" }), owner, "closeout-cancel-completed"), /Reopen this trip/);

    // Two Owners completing at once: one wins, the other is told.
    const race = await plan("Action race", -20, -15, { status: "delivered" });
    const racing = new TripCloseout(pool, organisationId, "test");
    const results = await Promise.allSettled([1, 2].map(async () => racing.complete(race.reference, await change(race), owner, "closeout-race")));
    assert.deepEqual(results.map(result => result.status).sort(), ["fulfilled", "rejected"]);
    assert.match(results.find(result => result.status === "rejected").reason.message, /already completed/);
    assert.equal(await count("SELECT count(*)::int AS n FROM twe.travel_plan_closeout_events WHERE plan_id=$1", [race.id]), 1);

    // The earlier feedback screen's cancel switch now needs a reason too.
    const legacy = await plan("Action legacy cancel", 12, 16);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.requestId = "closeout-legacy"; req.staff = owner; next(); });
    const pass = (_req, _res, next) => next();
    app.use("/api/agent/feedback", feedbackStaffRoutes({ repository: new FeedbackRepository(runtime, organisationId, "test"), auth: { requireMutation: pass, requirePermission: () => pass } }));
    const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
    try {
      const post = async value => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/feedback/plans/${legacy.id}/cancelled`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
        return [response.status, (await response.json()).data ?? null];
      };
      assert.deepEqual(await post({ cancelled: true }), [400, null]);
      assert.deepEqual(await post({ cancelled: true, reason: "Client changed plans" }), [200, { cancelled: true }]);
      assert.equal((await row(legacy)).cancellation_reason, "Client changed plans");
      assert.deepEqual(await post({ cancelled: true }), [200, { cancelled: true }], "Already cancelled: nothing to do");
      assert.deepEqual(await post({ cancelled: false }), [400, null]);
      assert.deepEqual(await post({ cancelled: false, reason: "Back on" }), [200, { cancelled: false }]);
      assert.deepEqual((await closeout.checklist(legacy.reference, owner)).events.map(item => item.event), ["trip_restored", "trip_cancelled"]);
    } finally { server.close(); }

    // Completing never makes the source enquiry look unsuccessful.
    const enquiry = randomUUID();
    await pool.query(`INSERT INTO twe.enquiries(id,organisation_id,kind,status,contact,details,notice_at) VALUES($1,$2,'personalised','closed',$3,'{}',now())`,
      [enquiry, organisationId, { name: "Closeout Retention", email: "closeout-retention@example.invalid" }]);
    await pool.query("UPDATE twe.enquiries SET closed_at=now()-interval '100 days' WHERE id=$1", [enquiry]);
    await pool.query("UPDATE twe.travel_plans SET source_kind='enquiry',source_enquiry_id=$2 WHERE id=$1", [race.id, enquiry]);
    const candidate = await pool.query(`SELECT twe.retention_anonymise_enquiry($1,'test',$2,'unsuccessful_enquiry') AS done`, [organisationId, enquiry]);
    assert.equal(candidate.rows[0].done, false, "A completed trip keeps its enquiry until the trip's own 12 months");
    assert.equal((await pool.query("SELECT anonymised_at FROM twe.enquiries WHERE id=$1", [enquiry])).rows[0].anonymised_at, null);
    assert.equal(byKey(await closeout.checklist(race.reference, owner)).enquiry_correction.state, "ok");
  } finally { await release(); }
}

// The daily automatic completion and the Owner summary, as the runtime role.
export async function closeoutAutoCompleteChecks({ pool, organisationId, staffId }) {
  const { owner, editor, runtime, payments, closeout, day, plan, byKey, release } = await setup({ pool, organisationId, staffId });
  const { TripAutoComplete } = await import("../../src/travel-plans/autocomplete.js");
  const { TripCloseoutDigestOutbox, deliverOneTripCloseoutDigest } = await import("../../src/travel-plans/closeout-digest.js");
  const state = async created => (await pool.query("SELECT completed_at,completion_method,completed_by FROM twe.travel_plans WHERE id=$1", [created.id])).rows[0];
  const events = async created => (await pool.query("SELECT method,actor_id,request_id FROM twe.travel_plan_closeout_events WHERE plan_id=$1 AND event='trip_completed'", [created.id])).rows;
  try {
    // An Owner who receives the summary.
    const summaryOwner = randomUUID();
    await pool.query("INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,role,notification_email) VALUES($1,$2,'https://closeout.invalid','closeout-owner','owner','closeout-owner@example.invalid')",
      [summaryOwner, organisationId]);

    // The Owner sets the days for this environment; stale saves and Editors are refused.
    assert.deepEqual(await closeout.settings(), { autoCompleteDays: 14, version: 0, updatedAt: null, automaticCompletion: false });
    await assert.rejects(closeout.updateSettings({ autoCompleteDays: 7, expectedVersion: 0 }, editor, "settings-editor"), { status: 403 });
    const saved = await closeout.updateSettings({ autoCompleteDays: 7, expectedVersion: 0 }, owner, "settings-save", true);
    assert.deepEqual([saved.autoCompleteDays, saved.version, saved.automaticCompletion], [7, 1, true]);
    await assert.rejects(closeout.updateSettings({ autoCompleteDays: 10, expectedVersion: 0 }, owner, "settings-stale"), /changed\. Reload/);
    await assert.rejects(closeout.updateSettings({ autoCompleteDays: 91, expectedVersion: 1 }, owner, "settings-range"), error => error.name === "ZodError");
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND action='travel_plan.closeout_settings_updated'", [organisationId])).rows[0].n, 1);

    const clean = await plan("Auto clean", -25, -20, { status: "delivered" });
    const warned = await plan("Auto warning only", -25, -20, { status: "delivered" });
    await payments.setTerms(warned.reference, { operationId: randomUUID(), expectedVersion: 0, currency: "GHS", feeMinor: 100000, depositMinor: 50000 }, owner, "auto-terms");
    await payments.record(warned.reference, { operationId: randomUUID(), expectedVersion: 1, amountMinor: 50000, receivedDate: day(-40), paymentReference: null, note: null }, owner, "auto-pay");
    const blocked = await plan("Auto credit owed", -25, -20, { status: "delivered" });
    await payments.setTerms(blocked.reference, { operationId: randomUUID(), expectedVersion: 0, currency: "GHS", feeMinor: 100000, depositMinor: 50000 }, owner, "auto-terms-2");
    await payments.record(blocked.reference, { operationId: randomUUID(), expectedVersion: 1, amountMinor: 120000, receivedDate: day(-40), paymentReference: null, note: "Paid twice", confirmOverpayment: true }, owner, "auto-over");
    const held = await plan("Auto reopened", -25, -20, { status: "delivered" });
    await pool.query("UPDATE twe.travel_plans SET auto_complete_not_before=now()+interval '29 days' WHERE id=$1", [held.id]);
    const recent = await plan("Auto recent", -8, -3, { status: "delivered" });
    const cancelledTrip = await plan("Auto cancelled", -25, -20, { status: "delivered" });
    await pool.query("UPDATE twe.travel_plans SET cancelled_at=now(),cancelled_by=$2,cancellation_reason='Weather' WHERE id=$1", [cancelledTrip.id, staffId]);
    const untouched = [held, recent, cancelledTrip];

    // With the flag off it only counts: nothing changes, nothing is queued.
    const counting = new TripAutoComplete(runtime, organisationId, "test");
    const counted = await counting.run();
    assert.equal(counted.dryRun, true);
    assert.ok(counted.completed >= 2 && counted.blocked >= 1, JSON.stringify(counted));
    assert.deepEqual(Object.keys(counted).sort(), ["blocked", "completed", "dryRun", "failed", "skipped"], "Counts only: no references or amounts to log");
    for (const item of [clean, warned, blocked, ...untouched]) assert.equal((await state(item)).completed_at, null);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.trip_autocomplete_runs WHERE organisation_id=$1", [organisationId])).rows[0].n, 0);
    await assert.rejects(counting.run({ dryRun: false }), /not enabled/);

    // Enabled: clean and warning-only trips complete; blocked and held ones don't.
    const service = new TripAutoComplete(runtime, organisationId, "test", { enabled: true });
    const result = await service.run();
    assert.equal(result.dryRun, false);
    for (const item of [clean, warned]) {
      assert.deepEqual(await state(item), { ...(await state(item)), completion_method: "auto", completed_by: null });
      assert.ok((await state(item)).completed_at, item.reference);
      assert.deepEqual(await events(item), [{ method: "auto", actor_id: null, request_id: "trip-autocomplete" }]);
    }
    for (const item of [blocked, ...untouched]) assert.equal((await state(item)).completed_at, null, item.reference);
    const blockedView = await closeout.checklist(blocked.reference, owner);
    assert.deepEqual([blockedView.lifecycle, blockedView.overdue, byKey(blockedView).credit.state], ["awaiting_closeout", true, "blocking"], "Blocked trips stay open and overdue");
    const autoView = await closeout.checklist(clean.reference, owner);
    assert.deepEqual([autoView.completion.method, autoView.completion.by, autoView.events[0].actorName], ["auto", null, null], "Shown as completed automatically");
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE record_id=$1 AND action='travel_plan.trip_completed' AND actor_id IS NULL", [clean.id])).rows[0].n, 1);

    // The same day again does nothing, however many times the worker restarts.
    assert.deepEqual(await service.run(), { dryRun: false, skipped: true });
    assert.equal((await events(clean)).length, 1);

    // One summary per active Owner, by reference only.
    const digest = (await pool.query("SELECT * FROM twe.trip_closeout_digests WHERE organisation_id=$1 AND recipient_id=$2", [organisationId, summaryOwner])).rows[0];
    assert.ok(digest.completed_references.includes(clean.reference) && digest.completed_references.includes(warned.reference));
    assert.ok(digest.blocked_references.includes(blocked.reference));
    assert.equal(digest.blocked_references.includes(held.reference), false);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.trip_closeout_digests WHERE organisation_id=$1 AND recipient_id=$2", [organisationId, staffId])).rows[0].n, 0, "Editors get no summary");
    const sent = [];
    const sender = { sendMessage: async (message, key) => { sent.push({ message, key }); return "provider-" + sent.length; } };
    const outbox = new TripCloseoutDigestOutbox(runtime, organisationId, { environment: "test", from: "Travel With Ease <no-reply@example.invalid>", portalOrigin: "https://portal.example.invalid" });
    while (await deliverOneTripCloseoutDigest(outbox, sender, null)) { /* drain */ }
    const mine = sent.find(item => item.key.endsWith(digest.id));
    assert.deepEqual(mine.message.to, ["testing@travelwitheasegh.com"], "Outside production only the test mailbox");
    assert.match(mine.message.subject, /^\[STAGING\] Travel With Ease — Trip closeout summary$/);
    assert.ok(mine.message.text.includes(clean.reference) && mine.message.text.includes(blocked.reference));
    const summaryLine = mine.message.text.split("\n").find(line => line.includes("completed automatically"));
    assert.doesNotMatch(mine.message.text, /Closeout Traveller|@example\.invalid|GHS/, "No traveller details or currency");
    assert.doesNotMatch(summaryLine.replace(/TP-[A-F0-9]{12}/g, ""), /\d{3,}/, "No amounts; only counts and references");
    const after = (await pool.query("SELECT status,provider_id FROM twe.trip_closeout_digests WHERE id=$1", [digest.id])).rows[0];
    assert.equal(after.status, "sent");
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.communication_messages WHERE business_record_id=$1 AND template_key='staff-trip-closeout-summary'", [digest.id])).rows[0].n, 1);
    assert.equal(await deliverOneTripCloseoutDigest(outbox, sender, null), false, "Sent once");

    // A reopened trip waits out its hold; once it passes, the next day completes it.
    await pool.query("UPDATE twe.travel_plans SET auto_complete_not_before=now()-interval '1 minute' WHERE id=$1", [held.id]);
    // Two workers on the same new day: only one runs, nothing completes twice.
    await pool.query("DELETE FROM twe.trip_closeout_digests WHERE organisation_id=$1", [organisationId]);
    await pool.query("DELETE FROM twe.trip_autocomplete_runs WHERE organisation_id=$1", [organisationId]);
    const workers = [new TripAutoComplete(pool, organisationId, "test", { enabled: true }), new TripAutoComplete(pool, organisationId, "test", { enabled: true })];
    const both = await Promise.all(workers.map(worker => worker.run()));
    assert.deepEqual(both.map(item => Boolean(item.skipped)).sort(), [false, true]);
    assert.deepEqual(await events(held), [{ method: "auto", actor_id: null, request_id: "trip-autocomplete" }]);
    assert.equal((await events(clean)).length, 1);
  } finally { await release(); }
}

// Archived and anonymised trips, cancelling a finished trip, restoring then
// completing, and reopening an automatic completion, as the runtime role.
export async function closeoutEdgeChecks({ pool, organisationId, staffId }) {
  const { owner, runtime, repository, closeout, plan, release } = await setup({ pool, organisationId, staffId });
  const { TripAutoComplete } = await import("../../src/travel-plans/autocomplete.js");
  const row = async created => (await pool.query("SELECT *,start_date::text AS start_date,end_date::text AS end_date FROM twe.travel_plans WHERE id=$1", [created.id])).rows[0];
  const change = async (created, extra = {}) => ({ expectedVersion: (await row(created)).version, idempotencyKey: randomUUID(), ...extra });
  const listed = async (created, filter) => (await repository.list({ ...filter, limit: 100 })).some(item => item.reference === created.reference);
  try {
    // Archived: out of every list, count and attention group; no checklist or
    // action; never completed automatically.
    const before = (await repository.summary()).lifecycle;
    const archived = await plan("Edge archived", -25, -20, { status: "delivered" });
    await pool.query("UPDATE twe.travel_plans SET archived_at=now() WHERE id=$1", [archived.id]);
    assert.deepEqual((await repository.summary()).lifecycle, before, "Archived trips are not counted");
    for (const filter of [{}, { trips: true }, { lifecycle: "awaiting_closeout" }, { overdue: true }]) assert.equal(await listed(archived, filter), false, JSON.stringify(filter));
    assert.equal((await repository.attention({ limit: 100 })).closeout.items.some(item => item.reference === archived.reference), false);
    assert.equal(tripLifecycle(await row(archived)), "archived", "Archived wins over every other state");
    await assert.rejects(closeout.checklist(archived.reference, owner), { status: 404 });
    for (const action of ["complete", "cancel", "reopen", "restore"])
      await assert.rejects(closeout[action](archived.reference, await change(archived, action === "complete" ? {} : { reason: "Archived" }), owner, "edge-archived-" + action), { status: 404 }, action);

    // Anonymised: the checklist still reads, but nothing can change it.
    const anonymised = await plan("Edge anonymised", -25, -20, { status: "delivered" });
    await pool.query("UPDATE twe.travel_plans SET anonymised_at=now() WHERE id=$1", [anonymised.id]);
    assert.equal((await closeout.checklist(anonymised.reference, owner)).lifecycle, "awaiting_closeout");
    await assert.rejects(closeout.complete(anonymised.reference, await change(anonymised), owner, "edge-anon-complete"), /removed under the retention policy/);
    await assert.rejects(closeout.cancel(anonymised.reference, await change(anonymised, { reason: "Gone" }), owner, "edge-anon-cancel"), /removed under the retention policy/);

    // A finished trip can be cancelled; restoring puts it back awaiting closeout,
    // and it can then be completed.
    const finished = await plan("Edge finished", -25, -20, { status: "delivered" });
    const cancelled = await closeout.cancel(finished.reference, await change(finished, { reason: "Client never travelled" }), owner, "edge-cancel-finished");
    assert.deepEqual([cancelled.lifecycle, cancelled.cancellation.reason, cancelled.autoCompleteAt], ["cancelled", "Client never travelled", null]);
    assert.equal(await listed(finished, { lifecycle: "awaiting_closeout" }), false);
    const restored = await closeout.restore(finished.reference, await change(finished, { reason: "Travelled after all" }), owner, "edge-restore");
    assert.deepEqual([restored.lifecycle, restored.cancellation, restored.overdue], ["awaiting_closeout", null, true]);
    assert.deepEqual([(await row(finished)).cancellation_reason, (await row(finished)).cancelled_by], [null, null], "Restoring clears the reason with the date");
    const completed = await closeout.complete(finished.reference, await change(finished, { note: "Closed after restore" }), owner, "edge-complete-restored");
    assert.deepEqual([completed.lifecycle, completed.completion.method, completed.completion.note], ["completed", "manual", "Closed after restore"]);
    assert.deepEqual(completed.events.map(event => event.event), ["trip_completed", "trip_restored", "trip_cancelled"]);

    // The daily run (another environment's run record, so it runs today) skips
    // archived and anonymised trips; an Owner can reopen what it completed, and
    // the hold keeps the next run away.
    const auto = await plan("Edge automatic", -25, -20, { status: "delivered" });
    const run = await new TripAutoComplete(runtime, organisationId, "staging", { enabled: true }).run();
    assert.deepEqual([run.dryRun, run.failed], [false, 0], "Archived and anonymised trips are never picked up, so nothing fails");
    for (const skipped of [archived, anonymised]) assert.equal((await row(skipped)).completed_at, null, skipped.reference);
    assert.equal((await row(auto)).completion_method, "auto");
    const reopened = await closeout.reopen(auto.reference, await change(auto, { reason: "Refund still being agreed" }), owner, "edge-reopen-auto");
    assert.deepEqual([reopened.lifecycle, reopened.completion, reopened.overdue], ["awaiting_closeout", null, false], "Reopened and held");
    assert.deepEqual(reopened.events.map(event => [event.event, event.method]), [["trip_reopened", "manual"], ["trip_completed", "auto"]]);
    const again = await new TripAutoComplete(runtime, organisationId, "development", { enabled: true }).run();
    assert.equal(again.dryRun, false);
    assert.equal((await row(auto)).completed_at, null, "The 30-day hold keeps the next run away");
  } finally { await release(); }
}
