import assert from "node:assert/strict";
import test from "node:test";
import { paystackFeeSourceRef, readPaystackFee, recordPaystackFee } from "./paystackFees.js";

const fakeTransaction = () => {
  const entries = [];
  return {
    entries,
    accountingEntry: {
      findFirst: async ({ where }) => entries.find((entry) => entry.organizationId === where.organizationId && entry.source === where.source && entry.sourceRef === where.sourceRef) ?? null,
      create: async ({ data }) => { const entry = { id: entries.length + 1, ...data }; entries.push(entry); return entry; },
    },
  };
};

test("a Paystack fee must be a whole number of pesewas below the payment", () => {
  assert.equal(readPaystackFee(293, 15000), 293);
  for (const [fees, amount] of [[0, 15000], [15000, 15000], [null, 15000], [1.5, 15000], [10, undefined]]) {
    assert.equal(readPaystackFee(fees, amount), null, `${fees}/${amount}`);
  }
});

test("each payment's fee is recorded once as a paid, protected expense", async () => {
  const tx = fakeTransaction();
  const paidAt = new Date("2026-12-25T10:00:00Z");
  const args = { organizationId: 7, reference: "DEV-abc", feePesewas: 1950, paidAt, invoiceNumber: "INV-0042", description: "Paystack fee for invoice INV-0042" };
  const first = await recordPaystackFee(tx, args);
  assert.deepEqual({ ...first, id: undefined }, {
    id: undefined, organizationId: 7, type: "EXPENSE", status: "PAID", source: "PAYSTACK_FEE", sourceRef: paystackFeeSourceRef("DEV-abc"),
    invoiceNumber: "INV-0042", currency: "GHS", amount: "19.50", serviceName: "Paystack fee",
    detail: "Paystack fee for invoice INV-0042. Paystack reference DEV-abc.", paidAt,
  });
  assert.equal((await recordPaystackFee(tx, args)).id, first.id);
  assert.equal(tx.entries.length, 1);
  assert.equal((await recordPaystackFee(tx, { ...args, reference: "DEV-def", feePesewas: 5 })).amount, "0.05");
});

test("no fee, no expense", async () => {
  const tx = fakeTransaction();
  for (const feePesewas of [null, 0]) assert.equal(await recordPaystackFee(tx, { organizationId: 7, reference: "DEV-x", feePesewas, paidAt: new Date(), description: "Paystack fee" }), null);
  assert.equal(tx.entries.length, 0);
});
