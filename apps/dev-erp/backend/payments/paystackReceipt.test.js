import assert from "node:assert/strict";
import test from "node:test";
import { buildPaystackReceiptEmail, createPaystackReceiptDelivery } from "./paystackReceipt.js";

const setup = ({ status = "SETTLED", enabled = true, fail = false } = {}) => {
  const record = { id: 1, status, type: "INVOICE", reference: "DEV-" + "a".repeat(64), organizationId: 7, customerEmail: "test@example.invalid", amountPesewas: 1250n, settledAt: new Date("2026-12-09"), receiptEmailStatus: "NOT_SENT", organization: { name: "Faako" }, invoice: { invoiceNumber: "INV-1", clientName: "Test", organizationId: 7 } };
  const sent = [];
  const prisma = { devErpPaystackPaymentIntent: {
    findUnique: async () => ({ ...record }),
    updateMany: async ({ where, data }) => {
      if (record.receiptEmailStatus !== where.receiptEmailStatus || (where.status && record.status !== where.status)) return { count: 0 };
      Object.assign(record, data); return { count: 1 };
    },
  } };
  const deliver = createPaystackReceiptDelivery({ prisma, enabled: () => enabled, sendEmail: async message => {
    sent.push(message); if (fail) throw new Error("Uncertain delivery");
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
