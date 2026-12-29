import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  NOTICES_PER_PLAN_PER_DAY, OverpaymentNoticeOutbox, OverpaymentNotices, deliverOneOverpaymentNotice,
} from "../../src/travel-plans/overpayment-notices.js";
import { TravelPlanPayments } from "../../src/travel-plans/payments.js";
import { TravelPlanRepository } from "../../src/travel-plans/repository.js";

// Staff email a client about unresolved credit. It goes to the enquiry contact,
// only an Owner or Superadmin sends it, only while credit exists, within the
// limits, once, and never with an amount that changed. Runs as the runtime role.
export async function overpaymentNoticeChecks({ pool, organisationId, otherOrg, staffId }) {
  const owner = { id: staffId, role: "owner", organisationId };
  const editor = { ...owner, role: "editor" };
  const client = await pool.connect();
  await client.query("SET ROLE twe_test_runtime");
  const query = (...args) => client.query(...args);
  const runtime = { query, connect: async () => ({ query, release() {} }) };
  const service = new OverpaymentNotices(runtime, organisationId, "test");
  const payments = new TravelPlanPayments(runtime, organisationId);
  const repository = new TravelPlanRepository(pool, organisationId);
  const body = title => ({ schemaVersion: 1, trip: { title, destination: "Cape Coast", startDate: "2028-06-01", endDate: "2028-06-05", currency: "GHS" },
    cover: { layout: "editorial", headline: title, heroMediaId: null }, sections: [], closing: { visible: false, heading: "Closing", message: "Thanks", action: "none" } });
  const pack = async (title, { email = "credit-client@example.invalid", enquiry = true } = {}) => {
    const created = await repository.create({ sourceKind: "scratch", sourceId: null, stage: "pack", body: body(title) }, editor, "notice-create");
    if (enquiry) {
      const enquiryId = randomUUID();
      await pool.query(`INSERT INTO twe.enquiries (id, organisation_id, kind, status, contact, details, notice_at)
        VALUES ($1, $2, 'personalised', 'new', $3, $4, now())`, [enquiryId, organisationId,
        { name: "Credit Client", ...(email ? { email } : {}), phone: "+233200000005" }, { source: "website_intake", entryType: "general", destination: "Cape Coast" }]);
      await pool.query("UPDATE twe.travel_plans SET source_kind='enquiry',source_enquiry_id=$3 WHERE organisation_id=$1 AND id=$2", [organisationId, created.id, enquiryId]);
    }
    await payments.setTerms(created.reference, { operationId: randomUUID(), expectedVersion: 0, currency: "GHS", feeMinor: 200000, depositMinor: 100000 }, owner, "notice-terms");
    return created;
  };
  const pay = (plan, amountMinor) => payments.record(plan.reference, { operationId: randomUUID(), expectedVersion: 1, amountMinor, receivedDate: "2026-12-29",
    paymentReference: null, note: "Synthetic overpayment", confirmOverpayment: true }, owner, "notice-pay");
  const send = (plan, key = randomUUID(), actor = owner) => service.send(plan.reference, key, actor, "notice-" + randomUUID());
  const backdate = (plan, minutes) => pool.query("UPDATE twe.overpayment_notices SET created_at=created_at-make_interval(mins=>$2) WHERE plan_id=$1", [plan.id, minutes]);
  try {
    // Nothing to say without credit.
    const credit = await pack("Credit notice pack");
    await assert.rejects(send(credit), error => error.status === 409 && /no unresolved credit/.test(error.message));
    await pay(credit, 200000);
    await assert.rejects(send(credit), { status: 409 }, "fully paid is not credit");
    await pay(credit, 50000);
    const ready = await service.list(credit.reference, owner);
    assert.equal(ready.canSend, true);
    assert.deepEqual(ready.recipient, { name: "Credit Client", email: "credit-client@example.invalid" });
    const asEditor = await service.list(credit.reference, editor);
    assert.equal(asEditor.canSend, false);
    assert.match(asEditor.unavailableReason, /Owner or Superadmin/);
    await assert.rejects(send(credit, randomUUID(), editor), { status: 403 });

    // One send, once; a retry with the same key is not sent twice.
    const key = randomUUID();
    const sent = await send(credit, key);
    assert.deepEqual([sent.replayed, sent.notice.creditMinor, sent.notice.currency, sent.notice.deliveryStatus], [false, 50000, "GHS", "pending"]);
    assert.equal((await send(credit, key)).replayed, true);
    const other = await pack("Other notice pack");
    await assert.rejects(send(other, key), { status: 409 }, "a key is tied to one pack");
    const message = (await pool.query("SELECT business_record_type,business_record_id,recipient_email,template_key,subject,status FROM twe.communication_messages m JOIN twe.overpayment_notices n ON n.message_id=m.id WHERE n.id=$1", [key])).rows[0];
    assert.deepEqual([message.business_record_type, message.business_record_id, message.recipient_email, message.template_key, message.status],
      ["travel_plan", credit.id, "credit-client@example.invalid", "overpayment-client", "queued"]);
    assert.match(message.subject, /^\[STAGING\] Your planning fee for your Cape Coast trip$/);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND record_id=$2 AND action='travel_plan.overpayment_notice_sent'", [organisationId, credit.id])).rows[0].n, 1);

    // Delivery: once, to the test mailbox, with the amounts staff saw.
    const delivered = [];
    const sender = { async sendMessage(payload, idempotencyKey) { delivered.push({ payload, idempotencyKey }); return "notice-provider-" + delivered.length; } };
    const outbox = new OverpaymentNoticeOutbox(runtime, organisationId, { environment: "test", from: "Travel With Ease <hello@travelwitheasegh.com>" });
    assert.equal(await deliverOneOverpaymentNotice(outbox, sender), true);
    assert.equal(delivered.length, 1);
    assert.deepEqual(delivered[0].payload.to, ["testing@travelwitheasegh.com"]);
    assert.match(delivered[0].payload.text, /We received GH₵2,500\.00, which is GH₵500\.00 more than your planning fee of GH₵2,000\.00\./);
    assert.match(delivered[0].idempotencyKey, /overpayment-notice-/);
    assert.equal((await pool.query("SELECT m.status FROM twe.communication_messages m JOIN twe.overpayment_notices n ON n.message_id=m.id WHERE n.id=$1", [key])).rows[0].status, "sent");
    assert.equal(await deliverOneOverpaymentNotice(outbox, sender), false, "nothing is sent twice");

    // Cooldown, then the daily cap for one pack.
    await assert.rejects(send(credit), error => error.status === 429 && /last 10 minutes/.test(error.message));
    assert.match((await service.list(credit.reference, owner)).unavailableReason, /last 10 minutes/, "the panel gives the same reason");
    for (let index = 1; index < NOTICES_PER_PLAN_PER_DAY; index++) { await backdate(credit, 15); await send(credit); }
    await backdate(credit, 15);
    await assert.rejects(send(credit), error => error.status === 429 && /3 times a day/.test(error.message));

    // A notice whose credit changed before delivery is cancelled, not sent.
    const changed = await pack("Changed credit pack");
    await pay(changed, 230000);
    const queued = await send(changed);
    await payments.record(changed.reference, { operationId: randomUUID(), expectedVersion: 1, amountMinor: 10000, receivedDate: "2026-12-29",
      paymentReference: "NOTICE-REFUND", note: "Part refund" }, owner, "notice-refund", "refund");
    await pool.query("UPDATE twe.overpayment_notices SET delivery_status='cancelled' WHERE organisation_id=$1 AND plan_id<>$2 AND delivery_status='pending'", [organisationId, changed.id]);
    assert.equal(await deliverOneOverpaymentNotice(outbox, sender), true);
    assert.equal(delivered.length, 1, "the changed amount was never emailed");
    const cancelled = (await pool.query("SELECT n.delivery_status,m.status,m.last_error_code FROM twe.overpayment_notices n JOIN twe.communication_messages m ON m.id=n.message_id WHERE n.id=$1", [queued.notice.id])).rows[0];
    assert.deepEqual(cancelled, { delivery_status: "cancelled", status: "failed", last_error_code: "not_sent" });

    // No enquiry contact, or no email on it: refused.
    const scratch = await pack("Scratch notice pack", { enquiry: false });
    await pay(scratch, 250000);
    await assert.rejects(send(scratch), error => error.status === 409 && /no enquiry contact/.test(error.message));
    assert.equal((await service.list(scratch.reference, owner)).recipient, null);
    const noEmail = await pack("No email notice pack", { email: null });
    await pay(noEmail, 250000);
    await assert.rejects(send(noEmail), { status: 409 });

    // Another organisation sees nothing of it.
    await assert.rejects(new OverpaymentNotices(runtime, otherOrg, "test").list(credit.reference, { ...owner, organisationId: otherOrg }), { status: 404 });
    // The record is not editable history: amounts must add up.
    await assert.rejects(pool.query("UPDATE twe.overpayment_notices SET credit_minor=credit_minor+1 WHERE id=$1", [key]), { code: "23514" });
  } finally {
    await client.query("RESET ROLE");
    client.release();
  }
}
