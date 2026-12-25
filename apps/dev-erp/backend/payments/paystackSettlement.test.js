import test from "node:test";
import assert from "node:assert/strict";
import { validateVerifiedPaystackPayment, validateVerifiedPaystackRefund } from "./paystackSettlement.js";

const intent = { provider: "PAYSTACK", status: "PENDING", reference: "INV-12345678", amountPesewas: 15000, currency: "GHS", type: "INVOICE", invoiceId: 42, organizationId: 7 };
const transaction = { reference: "INV-12345678", amountPesewas: 15000, currency: "GHS", status: "success" };

test("valid verified invoice payment returns a scoped settlement decision", () => {
  assert.deepEqual(validateVerifiedPaystackPayment({ intent, transaction }), {
    settled: true, reference: transaction.reference, amountPesewas: 15000, feePesewas: null, currency: "GHS",
    organizationId: 7, type: "INVOICE", invoiceId: 42, standalonePaymentId: null,
  });
});
test("the settlement carries Paystack's fee only when it is plausible", () => {
  assert.equal(validateVerifiedPaystackPayment({ intent, transaction: { ...transaction, feesPesewas: 293 } }).feePesewas, 293);
  for (const feesPesewas of [undefined, null, 0, -5, 15000, 20000, 12.5]) {
    assert.equal(validateVerifiedPaystackPayment({ intent, transaction: { ...transaction, feesPesewas } }).feePesewas, null, String(feesPesewas));
  }
});
test("valid standalone payment has no invoice posting target", () => {
  const result = validateVerifiedPaystackPayment({ intent: { ...intent, type: "STANDALONE", invoiceId: null, standalonePaymentId: 19 }, transaction });
  assert.equal(result.invoiceId, null);
  assert.equal(result.standalonePaymentId, 19);
});
test("pending provider status cannot settle", () => {
  assert.equal(validateVerifiedPaystackPayment({ intent, transaction: { ...transaction, status: "pending" } }).settled, false);
});
test("reject mismatched reference, amount and currency", () => {
  for (const changed of [{ reference: "OTHER-12345678" }, { amountPesewas: 100 }, { currency: "USD" }]) {
    assert.throws(() => validateVerifiedPaystackPayment({ intent, transaction: { ...transaction, ...changed } }));
  }
});
test("a verified late payment on a retired link is still recognised, never discarded", () => {
  for (const status of ["CANCELLED", "EXPIRED", "FAILED"]) {
    assert.equal(validateVerifiedPaystackPayment({ intent: { ...intent, status }, transaction }).settled, true);
    assert.throws(() => validateVerifiedPaystackPayment({ intent: { ...intent, status }, transaction: { ...transaction, amountPesewas: 100 } }));
  }
});

test("Prisma BigInt intent amounts are compared exactly without accepting string or unsafe values", () => {
  assert.equal(validateVerifiedPaystackPayment({ intent: { ...intent, amountPesewas: 15000n }, transaction }).settled, true);
  for (const amountPesewas of ["15000", 9007199254740992n, 0n]) {
    assert.throws(() => validateVerifiedPaystackPayment({ intent: { ...intent, amountPesewas }, transaction }), /amount mismatch/i);
  }
});

test("only a matched, processed full refund can adjust the ledger", () => {
  const context = {
    intent: { ...intent, status: "SETTLED" },
    transaction: { ...transaction, transactionId: 12, status: "reversed" },
    refundId: 7,
    refund: { id: 7, transactionId: 12, status: "processed", amountPesewas: 15000, currency: "GHS", processedAt: "2026-12-09T12:00:00Z" },
  };
  assert.equal(validateVerifiedPaystackRefund(context).processed, true);
  for (const status of ["pending", "processing", "failed"]) assert.equal(validateVerifiedPaystackRefund({ ...context, refund: { ...context.refund, status } }).processed, false);
  for (const change of [{ transactionId: 13 }, { amountPesewas: 1 }, { currency: "USD" }, { id: 8 }, { processedAt: null }]) assert.throws(() => validateVerifiedPaystackRefund({ ...context, refund: { ...context.refund, ...change } }));
  assert.throws(() => validateVerifiedPaystackRefund({ ...context, transaction: { ...context.transaction, status: "success" } }));
});

test("a refund can close a payment held for review", () => {
  const context = {
    intent: { ...intent, status: "NEEDS_REVIEW" },
    transaction: { ...transaction, transactionId: 12, status: "reversed" },
    refundId: 7,
    refund: { id: 7, transactionId: 12, status: "processed", amountPesewas: 15000, currency: "GHS", processedAt: "2026-12-20T12:00:00Z" },
  };
  assert.equal(validateVerifiedPaystackRefund(context).processed, true);
  for (const status of ["PENDING", "CANCELLED", "EXPIRED", "FAILED"]) assert.throws(() => validateVerifiedPaystackRefund({ ...context, intent: { ...intent, status } }));
});
