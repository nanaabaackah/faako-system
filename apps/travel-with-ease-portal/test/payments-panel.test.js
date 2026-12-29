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
