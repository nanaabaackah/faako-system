import assert from "node:assert/strict";
import test from "node:test";
import { allocateStandaloneReceipt, reconcilePaystackRefund } from "./paymentLedger.js";

const reference = "DEV-" + "b".repeat(64);
const date = new Date("2026-12-01T12:45:00.000Z");
const fixture = ({ existingInvoice = false, intentStatus = "SETTLED", customerEmail = "client@example.com" } = {}) => {
  const state = {
    intent: { id: 8, reference, type: "STANDALONE", provider: "PAYSTACK", organizationId: 2, standalonePaymentId: 7, currency: "GHS", amountPesewas: 2500n, status: intentStatus, providerVerifiedAt: date, lastProviderStatus: "success", createdByUserId: 4 },
    request: { id: 7, organizationId: 2, currency: "GHS", customerName: "Client", customerEmail: "client@example.com", description: "Consultation", receivedPesewas: 2500n, requestedPesewas: 2500n },
    invoices: existingInvoice ? [{ id: 10, organizationId: 2, invoiceNumber: "INV-EXISTING", currency: "GHS", clientEmail: customerEmail, clientName: "Client", status: "SENT", total: "100.00", paidAmount: "0.00", legacyPaidAmount: null, paymentLedgerActivatedAt: null }] : [],
    receipts: [{ id: 6, organizationId: 2, source: "PAYSTACK_STANDALONE", sourceRef: "paystack:" + reference, currency: "GHS", type: "REVENUE", status: "PAID", amount: "25.00", paidAt: date }],
    payments: [], ledger: [], audit: [], events: [],
  };
  const matches = (row, where) => Object.entries(where || {}).every(([key, value]) => value === null ? row[key] == null : row[key] === value);
  const invoiceById = id => state.invoices.find(row => row.id === id);
  const tx = {
    $queryRawUnsafe: async () => [],
    devErpPaystackPaymentIntent: {
      findFirst: async ({ where }) => matches(state.intent, where) ? state.intent : null,
      findUnique: async () => state.intent,
      update: async ({ data }) => Object.assign(state.intent, data),
    },
    devErpStandalonePaymentRequest: {
      findFirst: async ({ where }) => matches(state.request, where) ? state.request : null,
      update: async ({ data }) => Object.assign(state.request, data),
    },
    accountingEntry: {
      findMany: async ({ where }) => state.receipts.filter(row => matches(row, where)),
      findFirst: async ({ where }) => state.receipts.find(row => matches(row, where)) || null,
      aggregate: async ({ where }) => ({ _sum: { amount: state.receipts.filter(row => matches(row, where)).reduce((sum, row) => sum + Number(row.amount), 0).toFixed(2) } }),
      update: async ({ where, data }) => Object.assign(state.receipts.find(row => row.id === where.id), data),
      create: async ({ data }) => { const row = { id: state.receipts.length + 100, ...data }; state.receipts.push(row); return row; },
    },
    invoice: {
      findMany: async () => [],
      findFirst: async ({ where }) => state.invoices.find(row => matches(row, where)) || null,
      create: async ({ data }) => { const row = { id: 10, ...data }; state.invoices.push(row); return row; },
      update: async ({ where, data }) => Object.assign(invoiceById(where.id), data),
    },
    organisationProfile: { findUnique: async () => null },
    invoicePayment: {
      findUnique: async ({ where }) => state.payments.find(row => matches(row, where.organizationId_externalReferenceKey)) || null,
      create: async ({ data }) => { const row = { id: 11, verificationStatus: "PENDING_VERIFICATION", ...data }; state.payments.push(row); return row; },
      update: async ({ where, data }) => Object.assign(state.payments.find(row => row.id === where.id), data),
    },
    invoicePaymentLedgerEntry: {
      findFirst: async ({ where }) => state.ledger.find(row => matches(row, where)) || null,
      aggregate: async ({ where }) => ({ _sum: { signedAmount: state.ledger.filter(row => matches(row, where)).reduce((sum, row) => sum + Number(row.signedAmount), 0).toFixed(2) } }),
      create: async ({ data }) => { const row = { id: state.ledger.length + 1, status: "POSTED", ...data }; state.ledger.push(row); return row; },
    },
    devErpPaystackProviderEvent: {
      findUnique: async ({ where }) => state.events.find(row => matches(row, where)) || null,
      create: async ({ data }) => { state.events.push(data); return data; },
    },
    auditLog: { create: async ({ data }) => { state.audit.push(data); return data; } },
  };
  const prisma = { ...tx, $transaction: async (callback, options) => {
    assert.equal(options.isolationLevel, "Serializable");
    const saved = structuredClone(state);
    try { return await callback(tx); } catch (error) { Object.assign(state, saved); throw error; }
  } };
  const allocate = (invoiceId = null, organizationId = 2) => allocateStandaloneReceipt({ prisma, reference, organizationId, userId: 3, invoiceId });
  return { state, prisma, allocate };
};

test("generate a paid invoice from an existing verified receipt and replay without duplicating revenue", async () => {
  const { state, allocate } = fixture();
  const result = await allocate();
  assert.equal(result.created, true);
  assert.equal(state.invoices[0].status, "PAID");
  assert.equal(state.invoices[0].paidAmount, "25.00");
  assert.equal(state.invoices[0].legacyPaidAmount, "0.00");
  assert.equal(state.invoices[0].lineItems.create[0].description, "Consultation");
  assert.equal(state.receipts.length, 1);
  assert.equal(state.receipts[0].invoiceNumber, result.invoiceNumber);
  assert.equal(state.receipts[0].sourceRef, "paystack:" + reference);
  assert.equal(state.ledger.length, 1);
  assert.equal(state.ledger[0].metadata.allocation, true);
  assert.equal(state.payments[0].verificationStatus, "VERIFIED");
  const replay = await allocate();
  assert.equal(replay.invoiceId, result.invoiceId);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(state.invoices.length, 1);
  assert.equal(state.ledger.length, 1);
  assert.equal(state.receipts.length, 1);
});

test("attach to a matching invoice; preserve existing outstanding balance and reject reassignment", async () => {
  const { state, allocate } = fixture({ existingInvoice: true });
  const result = await allocate(10);
  assert.equal(result.created, false);
  assert.equal(state.invoices[0].paidAmount, "25.00");
  assert.equal(state.invoices[0].status, "SENT");
  assert.equal(state.receipts.length, 1);
  await assert.rejects(allocate(99), /already allocated/);
  assert.equal(state.ledger.length, 1);
});

test("reject pending, foreign organization, mismatched customer, and overpayment before allocation", async () => {
  await assert.rejects(fixture({ intentStatus: "PENDING" }).allocate(), /confirmed/);
  await assert.rejects(fixture().allocate(null, 99), /not found/);
  await assert.rejects(fixture({ existingInvoice: true, customerEmail: "other@example.com" }).allocate(10), /same customer/);
  const overpayment = fixture({ existingInvoice: true });
  overpayment.state.invoices[0].total = "10.00";
  await assert.rejects(overpayment.allocate(10), /outstanding balance/);
  assert.equal(overpayment.state.payments.length, 0);
});

test("confirmed provider refund updates allocated invoice and original receipt without duplicate accounting", async () => {
  const { state, allocate, prisma } = fixture();
  await allocate();
  const args = {
    prisma, reference, refundId: 1234, userId: 3,
    gateway: {
      verify: async () => ({ reference, transactionId: 1212, amountPesewas: 2500, currency: "GHS", status: "reversed" }),
      fetchRefund: async () => ({ id: 1234, transactionId: 1212, amountPesewas: 2500, currency: "GHS", status: "processed", processedAt: new Date("2026-12-02") }),
    },
  };
  const result = await reconcilePaystackRefund(args);
  assert.equal(result.processed, true);
  assert.equal(state.invoices[0].paidAmount, "0.00");
  assert.equal(state.invoices[0].status, "SENT");
  assert.equal(state.receipts.length, 2);
  assert.equal(state.receipts.reduce((sum, row) => sum + Number(row.amount), 0), 0);
  assert.equal(state.ledger.length, 2);
  assert.equal(state.payments[0].verificationStatus, "REVERSED");
  assert.equal((await reconcilePaystackRefund(args)).idempotentReplay, true);
  assert.equal(state.receipts.length, 2);
  assert.equal(state.ledger.length, 2);
});
