import assert from "node:assert/strict";
import test from "node:test";
import { buildPaystackReceiptEmail, createPaystackReceiptDelivery, receiptResendState } from "./paystackReceipt.js";

const at = value => new Date(value);
const setup = ({ status = "SETTLED", enabled = true, fail = false } = {}) => {
  const record = { id: 1, status, type: "INVOICE", reference: "DEV-" + "a".repeat(64), organizationId: 7, customerEmail: "test@example.invalid", amountPesewas: 1250n, settledAt: new Date("2026-12-09"), receiptEmailStatus: "NOT_SENT", receiptEmailClaimedAt: null, organization: { name: "Faako" }, invoice: { invoiceNumber: "INV-1", clientName: "Test", organizationId: 7 } };
  const sent = [];
  const prisma = { devErpPaystackPaymentIntent: {
    findUnique: async () => ({ ...record }),
    updateMany: async ({ where, data }) => {
      if (record.receiptEmailStatus !== where.receiptEmailStatus || ("receiptEmailClaimedAt" in where && +record.receiptEmailClaimedAt !== +where.receiptEmailClaimedAt) || (where.status && record.status !== where.status)) return { count: 0 };
      Object.assign(record, data); return { count: 1 };
    },
  } };
  const deliver = createPaystackReceiptDelivery({ prisma, enabled: () => enabled, sendEmail: async message => {
    sent.push(message); if (fail && sent.length === 1) throw new Error("Uncertain delivery");
  } });
  return { deliver, record, sent };
};

test("receipt email uses the shared theme and exact payment amount, not the invoice total", () => {
  const output = buildPaystackReceiptEmail({ brandName: "Faako", customerName: "<script>test</script>", description: "Invoice INV-1", reference: "reference", amountPesewas: 1250n, settledAt: new Date("2026-12-09") });
  assert.match(output.text, /12[.]50/);
  assert.match(output.text, /Invoice INV-1/);
  assert.equal(output.html.includes("<script>test</script>"), false);
});

test("concurrent webhook and staff requests send a single receipt", async () => {
  const { deliver, record, sent } = setup();
  await Promise.all([deliver(record.reference), deliver(record.reference), deliver(record.reference)]);
  assert.equal(sent.length, 1);
  assert.equal(record.receiptEmailStatus, "SENT");
  assert.equal((await deliver(record.reference)).status, "SENT");
  assert.equal(sent.length, 1);
});

test("uncertain delivery requires review and is not sent twice", async () => {
  const { deliver, record, sent } = setup({ fail: true });
  assert.equal((await deliver(record.reference)).status, "REVIEW");
  assert.equal((await deliver(record.reference)).status, "REVIEW");
  assert.equal(sent.length, 1);
});

test("disabled or unverified payments never send receipts", async () => {
  for (const options of [{ enabled: false }, { status: "PENDING" }]) {
    const { deliver, record, sent } = setup(options);
    assert.equal(await deliver(record.reference), null);
    assert.equal(sent.length, 0);
  }
});

test("an admin can resend after an uncertain delivery, reusing the idempotency key", async () => {
  const { deliver, record, sent } = setup({ fail: true });
  const now = at("2026-12-09T01:00:00Z");
  await deliver(record.reference, { now });
  const results = await Promise.all([1, 2, 3].map(() => deliver(record.reference, { resend: true, now: at("2026-12-09T01:01:00Z") })));
  assert.equal(results.filter(result => result.resent).length, 1);
  assert.equal(record.receiptEmailStatus, "SENT");
  assert.equal(sent.length, 2);
  assert.equal(sent[0].idempotencyKey, sent[1].idempotencyKey);
  assert.deepEqual(await deliver(record.reference, { resend: true, acceptDuplicate: true, now }), { status: "SENT" });
  assert.equal(sent.length, 2);
});

test("after a day, resending needs confirmation that the client may get it twice", async () => {
  const { deliver, record, sent } = setup({ fail: true });
  await deliver(record.reference, { now: at("2026-12-09T01:00:00Z") });
  const later = at("2026-12-10T00:30:00Z");
  assert.deepEqual(await deliver(record.reference, { resend: true, now: later }), { status: "REVIEW", needsConfirmation: true });
  assert.equal(sent.length, 1);
  assert.deepEqual(await deliver(record.reference, { resend: true, acceptDuplicate: true, now: later }), { status: "SENT", resent: true });
});

test("only uncertain or stuck receipts can be resent", () => {
  const base = { status: "SETTLED", settledAt: at("2026-12-09T00:00:00Z") };
  const state = (extra, now = "2026-12-09T02:00:00Z") => receiptResendState({ ...base, ...extra }, at(now));
  assert.equal(state({ receiptEmailStatus: "REVIEW" }), "SAFE");
  assert.equal(state({ receiptEmailStatus: "SENDING", receiptEmailClaimedAt: at("2026-12-09T01:55:00Z") }), null);
  assert.equal(state({ receiptEmailStatus: "SENDING", receiptEmailClaimedAt: at("2026-12-09T01:45:00Z") }), "SAFE");
  for (const extra of [{ receiptEmailStatus: "SENT" }, { receiptEmailStatus: "NOT_SENT" }, { receiptEmailStatus: "REVIEW", status: "PENDING" }, { receiptEmailStatus: "REVIEW", lastProviderStatus: "reversed" }]) assert.equal(state(extra), null);
});
