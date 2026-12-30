import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createWorkspaceFixture } from "./fixtures/workspace.js";

const pack = "/api/agent/travel-plans/TP-A10000000002";
const day = "2026-12-29";
const panel = readFileSync(new URL("../src/components/TravelPlanBuilder.jsx", import.meta.url), "utf8");

test("the demo ledger follows the API rules for overpayments, credit and refunds", async () => {
  const fixture = createWorkspaceFixture({ role: "owner", interactivePreview: true });
  const start = await fixture.get(pack + "/payments");
  assert.deepEqual([start.status, start.paidMinor, start.overpaidMinor], ["fully_paid", 10000, 0]);
  const payment = extra => ({ operationId: randomUUID(), expectedVersion: 1, amountMinor: 2500, receivedDate: day, paymentReference: null, note: null, ...extra });
  await assert.rejects(fixture.post(pack + "/payments", { json: payment() }), { status: 409 });
  const over = await fixture.post(pack + "/payments", { json: payment({ paymentReference: "MOMO 55", note: "Sent twice", confirmOverpayment: true }) });
  assert.deepEqual([over.status, over.overpaidMinor, over.fullyPaid], ["overpaid", 2500, true]);
  await assert.rejects(fixture.post(pack + "/payments", { json: payment({ paymentReference: "momo-55", note: "Again", confirmOverpayment: true }) }), { status: 409 });
  const refund = amountMinor => ({ operationId: randomUUID(), expectedVersion: 1, amountMinor, receivedDate: day, paymentReference: "REFUND-1", note: "Paid back" });
  await assert.rejects(fixture.post(pack + "/payment-refunds", { json: refund(2501) }), { status: 409 });
  const refunded = await fixture.post(pack + "/payment-refunds", { json: refund(1000) });
  assert.deepEqual([refunded.paidMinor, refunded.overpaidMinor], [11500, 1500]);
  const raised = await fixture.post(pack + "/payment-terms", { json: { operationId: randomUUID(), expectedVersion: 1, currency: "USD", feeMinor: 12000, depositMinor: 5000 } });
  assert.deepEqual([raised.status, raised.overpaidMinor, raised.balanceMinor], ["deposit_confirmed", 0, 500], "a higher fee uses the credit first");
  const lower = { operationId: randomUUID(), expectedVersion: 2, currency: "USD", feeMinor: 10000, depositMinor: 5000 };
  await assert.rejects(fixture.post(pack + "/payment-terms", { json: lower }), { status: 409 });
  assert.equal((await fixture.post(pack + "/payment-terms", { json: { ...lower, reason: "Discount", confirmOverpayment: true } })).overpaidMinor, 1500);
  const history = (await fixture.get(pack + "/payments")).history.map(entry => entry.kind);
  assert.deepEqual(history, ["refund", "payment", "payment"]);
});

test("editors cannot record payments or refunds in the demo", async () => {
  const fixture = createWorkspaceFixture({ role: "editor", interactivePreview: true });
  await assert.rejects(fixture.post(pack + "/payment-refunds", { json: {} }), { status: 403 });
  await assert.rejects(fixture.post(pack + "/payments", { json: {} }), { status: 403 });
});

test("the payments panel shows unresolved credit with its choices and asks before recording extra", () => {
  assert.match(panel, /<InlineNotice tone="warning" dismissible=\{false\} title=\{"Unresolved credit: " \+ credit\}/);
  assert.match(panel, />Record refund<\/Button><Button type="button" variant="secondary" disabled=\{unavailable\} onClick=\{\(\) => open\("terms"\)\}>Edit terms<\/Button>/);
  assert.match(panel, /Only an Owner or Superadmin can record a refund\./);
  assert.match(panel, /\["Credit", data\.overpaidMinor\]/);
  assert.match(panel, /route = "payment-refunds"/);
  assert.match(panel, /overBalance && <Checkbox label=\{"This is more than the outstanding balance of "/);
  assert.match(panel, /belowPaid && <>\s*<Checkbox/);
  assert.match(panel, /<TextareaField label="Reason for the lower fee" required/);
  assert.match(panel, /label=\{modal\.kind === "refund" \? "Refund reference" : "Payment reference"\} required=\{modal\.kind === "refund"\}/);
  assert.doesNotMatch(panel, /Payment must be within the outstanding balance/);
  assert.doesNotMatch(panel, /data\.balanceMinor === 0\} onClick=\{\(\) => open\("payment"\)\}/, "payments can still be recorded when the fee is paid");
});

test("the credit email is sent only by hand, to the enquiry contact, while credit exists", async () => {
  const fixture = createWorkspaceFixture({ role: "owner", interactivePreview: true });
  const notices = pack + "/overpayment-notices";
  const none = await fixture.get(notices);
  assert.deepEqual([none.canSend, none.items.length], [false, 0]);
  assert.match(none.unavailableReason, /no unresolved credit/);
  await fixture.post(pack + "/payments", { json: { operationId: randomUUID(), expectedVersion: 1, amountMinor: 2500, receivedDate: day, paymentReference: null, note: "Extra", confirmOverpayment: true } });
  const ready = await fixture.get(notices);
  assert.equal(ready.canSend, true);
  assert.equal(ready.recipient.email, "ama.demo@example.test");
  const key = randomUUID();
  const sent = await fixture.post(notices, { json: { idempotencyKey: key } });
  assert.equal(sent.creditMinor, 2500);
  assert.deepEqual(await fixture.post(notices, { json: { idempotencyKey: key } }), sent, "a retried click is not sent twice");
  await assert.rejects(fixture.post(notices, { json: { idempotencyKey: randomUUID() } }), { status: 429 });
  const editor = createWorkspaceFixture({ role: "editor", interactivePreview: true });
  await assert.rejects(editor.post(notices, { json: { idempotencyKey: randomUUID() } }), { status: 403 });
});

test("the credit notice offers the email with a confirmation naming the recipient", () => {
  const email = readFileSync(new URL("../src/components/CreditEmail.jsx", import.meta.url), "utf8");
  assert.match(panel, /\{canManage && <CreditEmail api=\{api\} session=\{session\} reference=\{reference\} credit=\{credit\}/);
  assert.match(email, />Send credit email<\/Button>/);
  assert.match(email, /<ERPConfirmDialog open=\{Boolean\(confirming\)\} title="Email the client about this credit\?"/);
  assert.match(email, /json: \{ idempotencyKey: confirming\.key \}, headers: \{ "X-CSRF-Token": session\.csrfToken \}/);
  assert.match(email, /recipient \|\| "The enquiry contact"\} gets an email saying \$\{credit\}/);
  assert.doesNotMatch(email, /useEffect\([^)]*api\.post/, "never sent on load");
});

test("a mistaken refund is reversed: the credit comes back and the refund is marked reversed", async () => {
  const fixture = createWorkspaceFixture({ role: "owner", interactivePreview: true });
  await fixture.post(pack + "/payments", { json: { operationId: randomUUID(), expectedVersion: 1, amountMinor: 2500, receivedDate: day, paymentReference: "MOMO 77", note: "Sent twice", confirmOverpayment: true } });
  const refundId = randomUUID();
  await fixture.post(pack + "/payment-refunds", { json: { operationId: refundId, expectedVersion: 1, amountMinor: 2500, receivedDate: day, paymentReference: "REFUND-9", note: "Paid back" } });
  const undo = { operationId: randomUUID(), expectedVersion: 1, paymentId: refundId, receivedDate: day, note: "Transfer bounced" };
  const undone = await fixture.post(pack + "/payment-reversals", { json: undo });
  assert.deepEqual([undone.status, undone.overpaidMinor], ["overpaid", 2500]);
  await assert.rejects(fixture.post(pack + "/payment-reversals", { json: { ...undo, operationId: randomUUID() } }), { status: 409 }, "once only");
  const history = (await fixture.get(pack + "/payments")).history;
  assert.equal(history[0].kind, "refund_reversal");
  assert.equal(history.find(entry => entry.id === refundId).reversed, true);
  // The panel offers it on refunds and words it as giving the credit back.
  assert.match(panel, /\(entry\.kind === "payment" \|\| entry\.kind === "refund"\) && !entry\.reversed/);
  assert.match(panel, /entry\.kind === "refund" \? "Reverse refund" : "Reverse payment"/);
  assert.match(panel, /The credit comes back and the refund remains in the history, marked reversed\./);
});

test("scratch and template packs can be marked as a group trip in the demo, like the API", async () => {
  const fixture = createWorkspaceFixture({ role: "owner", interactivePreview: true });
  const body = { schemaVersion: 1, trip: { title: "Scratch group", destination: "Accra", startDate: "2028-06-01", endDate: "2028-06-05", currency: "GHS", travellerCount: 3 }, cover: { layout: "editorial", headline: "Scratch group", heroMediaId: null }, sections: [], closing: { visible: false, heading: "Closing", message: "Thanks", action: "none" } };
  const created = await fixture.post("/api/agent/travel-plans", { json: { sourceKind: "scratch", sourceId: null, stage: "pack", body } });
  assert.equal(created.group_trip_switchable, true);
  const marked = await fixture.post(`/api/agent/travel-plans/${created.reference}/group-trip`, { json: { groupTrip: true } });
  assert.deepEqual([marked.group_trip, marked.group_trip_marked], [true, true]);
  await assert.rejects(fixture.post(pack + "/group-trip", { json: { groupTrip: true } }), { status: 409 }, "enquiry packs follow their enquiry");
  await assert.rejects(fixture.post(`/api/agent/travel-plans/${created.reference}/group-trip`, { json: { groupTrip: "yes" } }), { status: 400 });
  assert.match(panel, /record\.group_trip_switchable && <GroupTripSwitch/);
  assert.match(panel, /<Switch label="Group trip" hint="Flights get one seat box per traveller\. Uses the number of travellers\."/);
  assert.match(panel, /const seatGroup=record\.stage==="pack"&&record\.group_trip\?/);
});
