import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { RetentionService } from "../../src/retention/service.js";

// Data retention end to end, as the hosted worker role. Runs after the
// feedback drill, whose travel pack, payments, feedback and emails become
// the "completed trip" once its dates are moved back.
export async function retentionChecks({ pool, organisationId, staffId }) {
  const owner = { id: staffId, role: "owner", organisationId };
  const one = async (sql, values) => (await pool.query(sql, values)).rows[0];
  const plan = await one(`SELECT p.id, p.reference, p.title FROM twe.travel_plans p JOIN twe.feedback_requests r
    ON r.organisation_id = p.organisation_id AND r.plan_id = p.id WHERE p.organisation_id = $1 LIMIT 1`, [organisationId]);
  assert.ok(plan, "The feedback drill left a travel pack with feedback");
  const paymentsBefore = await one("SELECT count(*)::int AS n, sum(amount_minor)::bigint AS total FROM twe.travel_plan_payments WHERE organisation_id = $1 AND plan_id = $2", [organisationId, plan.id]);

  // An unsuccessful enquiry closed 100 days ago, and one closed recently.
  const oldEnquiry = randomUUID(), recentEnquiry = randomUUID();
  for (const id of [oldEnquiry, recentEnquiry]) {
    await pool.query(`INSERT INTO twe.enquiries (id, organisation_id, kind, status, contact, details, notice_at)
      VALUES ($1, $2, 'personalised', 'closed', $3, $4, now())`, [id, organisationId,
      { name: "Kofi Retention", email: "kofi-retention@example.invalid", phone: "+233200000000" },
      { destination: "Zanzibar", entryType: "service", notes: "Allergic to peanuts", answers: { 541981576: "Zanzibar" } }]);
    await pool.query(`INSERT INTO twe.enquiry_revisions (id, organisation_id, enquiry_id, version, contact, details, change_kind, request_id)
      SELECT $1, organisation_id, id, 0, contact, details, 'original', 'retention-drill' FROM twe.enquiries WHERE id = $2`, [randomUUID(), id]);
    await pool.query(`INSERT INTO twe.communication_messages (id, organisation_id, environment, business_record_type, business_record_id, recipient_email, recipient_name, template_key, subject, status)
      VALUES ($1, $2, 'test', 'enquiry', $3, 'kofi-retention@example.invalid', 'Kofi', 'enquiry-acknowledgement', 'Thanks, Kofi', 'sent')`, [randomUUID(), organisationId, id]);
  }
  const closedAt = await one("SELECT closed_at FROM twe.enquiries WHERE id = $1", [recentEnquiry]);
  assert.ok(closedAt.closed_at, "Closing an enquiry records when");
  await pool.query("UPDATE twe.enquiries SET closed_at = now() - interval '100 days' WHERE id = $1", [oldEnquiry]);

  // Security events older than 12 months go; business evidence stays.
  const oldLogin = randomUUID(), oldApproval = randomUUID(), newLogin = randomUUID();
  await pool.query(`INSERT INTO twe.audit_records (id, organisation_id, actor_id, action, record_id, request_id, created_at) VALUES
    ($1, $4, NULL, 'auth.login', NULL, 'retention-drill', now() - interval '13 months'),
    ($2, $4, NULL, 'travel_plan.approved', NULL, 'retention-drill', now() - interval '13 months'),
    ($3, $4, NULL, 'auth.login', NULL, 'retention-drill', now() - interval '11 months')`, [oldLogin, oldApproval, newLogin, organisationId]);
  const oldSession = "e".repeat(64);
  await pool.query(`INSERT INTO twe.staff_sessions (token_hash, organisation_id, user_id, csrf_hash, created_at, expires_at)
    VALUES ($1, $2, $3, $4, now() - interval '20 days', now() - interval '10 days')`, [oldSession, organisationId, staffId, "f".repeat(64)]);

  await pool.query("UPDATE twe.travel_plans SET start_date = (now() - interval '13 months' - interval '6 days')::date, end_date = (now() - interval '13 months')::date WHERE id = $1", [plan.id]);

  // Closeout words can name people, so they go with the rest of the plan's details.
  if ((await one("SELECT cancelled_at FROM twe.travel_plans WHERE id = $1", [plan.id])).cancelled_at) {
    await pool.query("UPDATE twe.travel_plans SET cancellation_reason = 'Ama fell ill' WHERE id = $1", [plan.id]);
  } else {
    await pool.query("UPDATE twe.travel_plans SET completed_at = now(), completion_method = 'manual', completed_by = $2, completion_note = 'Ama loved Kumasi' WHERE id = $1", [plan.id, staffId]);
  }
  await pool.query(`INSERT INTO twe.travel_plan_closeout_events (id, organisation_id, plan_id, event, method, actor_id, reason, note, overrides, idempotency_key, request_id)
    VALUES ($1, $2, $3, 'trip_completed', 'manual', $4, 'Ama flew home early', 'Call Ama next year', $5, $6, 'retention-drill')`,
  [randomUUID(), organisationId, plan.id, staffId, JSON.stringify([{ item: "credit", reason: "Ama keeps the credit" }]), randomUUID()]);

  const client = await pool.connect();
  await client.query("SET ROLE twe_test_runtime");
  const query = (...args) => client.query(...args);
  const runtime = { query, connect: async () => ({ query, release() {} }) };
  try {
    // Counting changes nothing, and running needs the environment flag.
    const counting = new RetentionService(runtime, organisationId, "test");
    const counted = await counting.run();
    assert.equal(counted.dryRun, true);
    assert.equal(counted.unsuccessfulEnquiries, 1);
    assert.equal(counted.completedTrips, 1);
    assert.equal(counted.securityAuditEvents, 1);
    assert.ok(counted.expiredSessions >= 1);
    await assert.rejects(counting.run({ dryRun: false }), /not enabled/);
    assert.equal((await one("SELECT anonymised_at FROM twe.travel_plans WHERE id = $1", [plan.id])).anonymised_at, null);
    const summary = await counting.summary();
    assert.equal(summary.enabled, false);
    assert.equal(summary.due.completedTrips, 1);

    // The runtime role can't reach the helpers or bypass the history guard.
    await assert.rejects(query("SELECT twe.retention_redact_plan($1, $2)", [organisationId, plan.id]), /permission denied/);
    await query("BEGIN");
    await query("SELECT set_config('twe.retention', 'on', true)");
    await assert.rejects(query("UPDATE twe.enquiry_revisions SET details = '{}' WHERE enquiry_id = $1", [oldEnquiry]), /permission denied|append-only/);
    await query("ROLLBACK");
    await assert.rejects(query("SELECT twe.retention_anonymise_plan($1, 'staging', $2, 'completed_trip')", [organisationId, plan.id]), /identity mismatch/);

    // A hold wins over the date; releasing it lets the next run proceed.
    const service = new RetentionService(runtime, organisationId, "test", { enabled: true });
    await assert.rejects(service.setHold({ type: "travel_plan", id: plan.id, hold: true }, owner, "hold-no-reason"), { status: 400 });
    const held = await service.setHold({ type: "travel_plan", id: plan.id, hold: true, reason: "Refund dispute" }, owner, "hold-set");
    assert.equal(held.hold.reason, "Refund dispute");
    const heldRun = await service.run();
    assert.equal(heldRun.completedTrips, 0, "A held trip is skipped");
    assert.equal(heldRun.unsuccessfulEnquiries, 1, "Other due records still go");
    assert.equal(heldRun.securityAuditEvents, 1);
    assert.equal((await service.summary()).holds.some(item => item.id === plan.id), true);
    await service.setHold({ type: "travel_plan", id: plan.id, hold: false }, owner, "hold-release");

    const result = await service.run();
    assert.equal(result.dryRun, false);
    assert.equal(result.completedTrips, 1);
    assert.equal(result.unsuccessfulEnquiries + result.securityAuditEvents, 0, "Already done by the earlier run");

    // The completed trip keeps its shape, dates and money; people go.
    const after = await one("SELECT title, destination, anonymised_at FROM twe.travel_plans WHERE id = $1", [plan.id]);
    assert.equal(after.title, "Anonymised trip");
    assert.ok(after.destination && after.anonymised_at);
    assert.equal(await one("SELECT count(*)::int AS n FROM twe.travel_plan_revisions WHERE plan_id = $1 AND body <> '{\"anonymised\":true}'::jsonb", [plan.id]).then(row => row.n), 0);
    assert.match((await one("SELECT recipient_email, recipient_name FROM twe.travel_pack_shares WHERE plan_id = $1", [plan.id])).recipient_email, /@anonymised\.invalid$/);
    const feedback = await one("SELECT recipient_email, recipient_name, anonymised_at FROM twe.feedback_requests WHERE plan_id = $1", [plan.id]);
    assert.equal(feedback.recipient_name, "Removed");
    assert.ok(feedback.anonymised_at);
    assert.equal(await one(`SELECT count(*)::int AS n FROM twe.feedback_responses x JOIN twe.feedback_requests r ON r.id = x.request_id
      WHERE r.plan_id = $1 AND x.private_note IS NOT NULL`, [plan.id]).then(row => row.n), 0);
    assert.equal(await one(`SELECT count(*)::int AS n FROM twe.communication_messages WHERE organisation_id = $1 AND business_record_id = $2
      AND recipient_email NOT LIKE '%@anonymised.invalid'`, [organisationId, plan.id]).then(row => row.n), 0);
    assert.deepEqual(await one("SELECT count(*)::int AS n, sum(amount_minor)::bigint AS total FROM twe.travel_plan_payments WHERE organisation_id = $1 AND plan_id = $2", [organisationId, plan.id]),
      paymentsBefore, "Payments are financial records and are never touched");
    assert.ok(await one("SELECT 1 AS ok FROM twe.audit_records WHERE action = 'retention.travel_plan_anonymised' AND record_id = $1", [plan.id]));
    assert.deepEqual(await one("SELECT completion_note, cancellation_reason FROM twe.travel_plans WHERE id = $1", [plan.id]), { completion_note: null, cancellation_reason: null });
    const closeoutEvents = (await pool.query("SELECT event, reason, note, overrides, request_id FROM twe.travel_plan_closeout_events WHERE plan_id = $1 ORDER BY created_at", [plan.id])).rows;
    assert.ok(closeoutEvents.length >= 1);
    for (const event of closeoutEvents) {
      assert.ok(event.reason === null || event.reason === "Removed", event.event);
      assert.equal(event.note, null);
      assert.ok(event.overrides.every(entry => entry.reason === "Removed" && entry.item));
    }
    assert.deepEqual(closeoutEvents.find(event => event.request_id === "retention-drill"),
      { event: "trip_completed", reason: "Removed", note: null, overrides: [{ item: "credit", reason: "Removed" }], request_id: "retention-drill" }, "What happened stays; the words go");

    // The unsuccessful enquiry keeps reportable fields only.
    const enquiry = await one("SELECT contact, details, anonymised_at FROM twe.enquiries WHERE id = $1", [oldEnquiry]);
    assert.deepEqual(enquiry.contact, { name: "Removed" });
    assert.deepEqual(enquiry.details, { anonymised: true, destination: "Zanzibar", entryType: "service" });
    assert.deepEqual((await one("SELECT contact FROM twe.enquiry_revisions WHERE enquiry_id = $1", [oldEnquiry])).contact, { name: "Removed" });
    const message = await one("SELECT recipient_email, recipient_name, subject FROM twe.communication_messages WHERE business_record_id = $1", [oldEnquiry]);
    assert.match(message.recipient_email, /@anonymised\.invalid$/);
    assert.equal(message.subject, "Removed");
    assert.equal((await one("SELECT anonymised_at FROM twe.enquiries WHERE id = $1", [recentEnquiry])).anonymised_at, null, "Closed 0 days ago: kept");

    assert.equal(await one("SELECT count(*)::int AS n FROM twe.audit_records WHERE id = ANY($1)", [[oldLogin, oldApproval, newLogin]]).then(row => row.n), 2);
    assert.ok(await one("SELECT 1 AS ok FROM twe.audit_records WHERE id = $1", [oldApproval]), "Approvals are business evidence");
    assert.equal(await one("SELECT count(*)::int AS n FROM twe.staff_sessions WHERE token_hash = $1", [oldSession]).then(row => row.n), 0);

    // Anonymised records are read-only and can't be put on hold.
    await assert.rejects(service.setHold({ type: "enquiry", id: oldEnquiry, hold: true, reason: "Late" }, owner, "hold-late"), { status: 404 });
    const rerun = await service.run();
    assert.equal(rerun.completedTrips + rerun.unsuccessfulEnquiries, 0, "Nothing is anonymised twice");
  } finally { await client.query("RESET ROLE"); client.release(); }
}
