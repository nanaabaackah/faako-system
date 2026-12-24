import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  buildExternalReferenceKey,
  createInvoicePaymentHandlers,
  fingerprintPaymentRequest,
} from "./paymentLedger.js";

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const request = ({ body = {}, params = {}, userId = 1, organizationId = 2, key = "payment-key-123" } = {}) => ({
  body,
  params,
  headers: { "idempotency-key": key, "x-request-id": "request-1" },
  user: { userId, organizationId, fullName: `User ${userId}`, email: `user${userId}@example.com`, roleName: "Admin" },
  ip: "127.0.0.1",
});

const buildPrisma = () => {
  const state = {
    invoice: { id: 10, organizationId: 2, invoiceNumber: "INV-010", status: "SENT", currency: "GHS", clientName: "Acme", total: "100.00", paidAmount: "0.00", legacyPaidAmount: null, paymentLedgerActivatedAt: null, lineItems: [] },
    payments: [], ledger: [], claims: [], audit: [], accounting: null, intents: [],
  };
  let nextPaymentId = 1;
  let nextLedgerId = 1;
  let nextClaimId = 1;
  const attach = (payment) => ({
    ...payment,
    recordedByUser: { id: payment.recordedByUserId, fullName: `User ${payment.recordedByUserId}`, email: `user${payment.recordedByUserId}@example.com` },
    verifiedByUser: payment.verifiedByUserId ? { id: payment.verifiedByUserId, fullName: `User ${payment.verifiedByUserId}`, email: `user${payment.verifiedByUserId}@example.com` } : null,
    rejectedByUser: null,
    ledgerEntries: state.ledger.filter((entry) => entry.paymentId === payment.id),
  });
  const tx = {
    $executeRawUnsafe: async () => 1,
    invoice: {
      findFirst: async ({ where }) => where.id === state.invoice.id && (!where.organizationId || where.organizationId === state.invoice.organizationId) ? state.invoice : null,
      update: async ({ data }) => { state.invoice = { ...state.invoice, ...data }; return state.invoice; },
    },
    invoicePayment: {
      create: async ({ data }) => {
        if (data.externalReferenceKey && state.payments.some((payment) => payment.externalReferenceKey === data.externalReferenceKey)) throw Object.assign(new Error("duplicate reference"), { code: "P2002" });
        const payment = { id: nextPaymentId++, transactionId: `payment-${nextPaymentId}`, verificationStatus: "PENDING_VERIFICATION", createdAt: new Date(), ...data };
        state.payments.push(payment);
        return attach(payment);
      },
      findFirst: async ({ where }) => state.payments.find((payment) => payment.id === where.id && payment.invoiceId === where.invoiceId && payment.organizationId === where.organizationId && (!where.verificationStatus || payment.verificationStatus === where.verificationStatus)) || null,
      findUnique: async ({ where }) => { const payment = state.payments.find((entry) => entry.id === where.id); return payment ? attach(payment) : null; },
      update: async ({ where, data }) => { const payment = state.payments.find((entry) => entry.id === where.id); Object.assign(payment, data); return payment; },
      findMany: async () => state.payments.map(attach),
    },
    invoicePaymentLedgerEntry: {
      create: async ({ data }) => {
        if (data.reversesEntryId && state.ledger.some((entry) => entry.reversesEntryId === data.reversesEntryId)) throw Object.assign(new Error("duplicate reversal"), { code: "P2002" });
        const entry = { id: nextLedgerId++, transactionId: `ledger-${nextLedgerId}`, status: "POSTED", postedAt: new Date(), ...data };
        state.ledger.push(entry);
        return entry;
      },
      findFirst: async ({ where }) => state.ledger.find((entry) => entry.paymentId === where.paymentId && entry.entryType === where.entryType) || null,
      findMany: async () => state.ledger,
      aggregate: async () => ({ _sum: { signedAmount: state.ledger.reduce((sum, entry) => sum + Number(entry.signedAmount), 0).toFixed(2) } }),
    },
    paymentIdempotencyClaim: {
      create: async ({ data }) => {
        if (state.claims.some((claim) => claim.organizationId === data.organizationId && claim.operation === data.operation && claim.idempotencyKey === data.idempotencyKey)) throw Object.assign(new Error("duplicate claim"), { code: "P2002" });
        const claim = { id: nextClaimId++, ...data, completedAt: null, responseSnapshot: null };
        state.claims.push(claim);
        return claim;
      },
      update: async ({ where, data }) => { const claim = state.claims.find((entry) => entry.id === where.id); Object.assign(claim, data); return claim; },
      findUnique: async ({ where }) => state.claims.find((claim) => {
        const key = where.organizationId_operation_idempotencyKey;
        return claim.organizationId === key.organizationId && claim.operation === key.operation && claim.idempotencyKey === key.idempotencyKey;
      }) || null,
    },
    accountingEntry: {
      aggregate: async () => ({ _sum: { amount: null } }),
      findFirst: async () => state.accounting,
      create: async ({ data }) => { state.accounting = { id: 1, ...data }; return state.accounting; },
      update: async ({ data }) => { state.accounting = { ...state.accounting, ...data }; return state.accounting; },
    },
    auditLog: { create: async ({ data }) => { state.audit.push(data); return data; } },
    devErpPaystackPaymentIntent: {
      findFirst: async ({ where }) => state.intents.find((intent) => intent.invoiceId === where.invoiceId && intent.organizationId === where.organizationId &&
        (where.status?.in ? where.status.in.includes(intent.status) : intent.status === where.status)) || null,
    },
  };
  const prisma = {
    ...tx,
    $transaction: async (callback) => {
      const snapshot = structuredClone(state);
      try { return await callback(tx); }
      catch (error) { Object.assign(state, snapshot); throw error; }
    },
  };
  return { prisma, state };
};

const handlersFor = (prisma) => createInvoicePaymentHandlers({
  prisma,
  isGlobalAdmin: () => false,
  serializeInvoice: (invoice) => ({ ...invoice, total: Number(invoice.total), paidAmount: Number(invoice.paidAmount) }),
});

test("payment fingerprints are canonical and provider references are scoped", () => {
  assert.equal(fingerprintPaymentRequest({ b: 2, a: 1 }), fingerprintPaymentRequest({ a: 1, b: 2 }));
  assert.equal(buildExternalReferenceKey({ method: "MOBILE_MONEY", provider: "MTN MoMo", externalReference: " ABC 123 " }), "MOBILE_MONEY:mtn-momo:abc123");
});

test("recording a confirmed payment posts and synchronizes accounting atomically", async () => {
  const { prisma, state } = buildPrisma();
  const res = createResponse();
  await handlersFor(prisma).record(request({ params: { id: "10" }, body: { amount: "25.00", currency: "GHS", method: "MOBILE_MONEY", provider: "MTN", externalReference: "TX-1", paidAt: "2026-10-18" } }), res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.payment.verificationStatus, "VERIFIED");
  assert.equal(res.body.payment.recordedBy.id, res.body.payment.verifiedBy.id);
  assert.equal(state.invoice.paidAmount, "25.00");
  assert.equal(state.accounting.amount, "25.00");
  assert.equal(state.ledger.length, 1);
  assert.equal(res.body.settled, true);
});

test("identical retries return the original posted payment and do not create duplicates", async () => {
  const { prisma, state } = buildPrisma();
  const handler = handlersFor(prisma).record;
  const input = { params: { id: "10" }, body: { amount: "25.00", currency: "GHS", method: "BANK_TRANSFER", externalReference: "BANK-1", paidAt: "2026-10-18" } };
  await handler(request(input), createResponse());
  const replay = createResponse();
  await handler(request(input), replay);
  assert.equal(replay.statusCode, 200);
  assert.equal(replay.body.idempotentReplay, true);
  assert.equal(state.payments.length, 1);
  assert.equal(state.ledger.length, 1);
  assert.equal(state.invoice.paidAmount, "25.00");
});

for (const [label, message, meta] of [
  ["legacy metadata", "could not serialize access due to concurrent update", { code: "40001" }],
  ["driver adapter metadata", "could not serialize access due to concurrent update", { driverAdapterError: { cause: { originalCode: "40001" } } }],
  ["raw-query message", 'Raw query failed. Code: `40001`. Message: `could not serialize access due to concurrent update`', {}],
]) {
  test(`wrapped PostgreSQL serialization failures retry the whole payment transaction (${label})`, async () => {
    const { prisma, state } = buildPrisma();
    const transaction = prisma.$transaction;
    let attempts = 0;
    prisma.$transaction = async (callback, options) => {
      attempts += 1;
      assert.equal(options.isolationLevel, "Serializable");
      if (attempts === 1) throw Object.assign(new Error(message), { code: "P2010", meta });
      return transaction(callback);
    };
    const res = createResponse();
    await handlersFor(prisma).record(request({ params: { id: "10" }, body: { amount: "25.00", method: "CASH", paidAt: "2026-10-18" } }), res);
    assert.equal(res.statusCode, 201);
    assert.equal(attempts, 2);
    assert.equal(state.payments.length, 1);
    assert.equal(state.ledger.length, 1);
    assert.equal(state.invoice.paidAmount, "25.00");
  });
}

test("unrelated raw SQL errors are not retried", async () => {
  const { prisma, state } = buildPrisma();
  let attempts = 0;
  const failure = Object.assign(new Error('Raw query failed. Code: `23503`.'), { code: "P2010", meta: { code: "23503" } });
  prisma.$transaction = async () => {
    attempts += 1;
    throw failure;
  };
  await assert.rejects(handlersFor(prisma).record(request({ params: { id: "10" }, body: { amount: "25.00", method: "CASH", paidAt: "2026-10-18" } }), createResponse()), (error) => error === failure);
  assert.equal(attempts, 1);
  assert.equal(state.payments.length, 0);
});

test("exhausted serialization retries return a safe retry response without posting", async () => {
  const { prisma, state } = buildPrisma();
  let attempts = 0;
  prisma.$transaction = async () => {
    attempts += 1;
    throw Object.assign(new Error("could not serialize access due to concurrent update"), {
      code: "P2010", meta: { code: "40001" },
    });
  };
  const res = createResponse();
  await handlersFor(prisma).record(request({ params: { id: "10" }, body: { amount: "25.00", method: "CASH", paidAt: "2026-10-18" } }), res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, "PAYMENT_TRANSACTION_RETRY");
  assert.equal(attempts, 3);
  assert.equal(state.payments.length, 0);
  assert.equal(state.ledger.length, 0);
});

test("one owner can record and reverse a payment", async () => {
  const { prisma, state } = buildPrisma();
  const handlers = handlersFor(prisma);
  const recorded = createResponse();
  await handlers.record(request({ params: { id: "10" }, body: { amount: "25.00", method: "CASH", paidAt: "2026-10-18" } }), recorded);
  assert.equal(state.invoice.paidAmount, "25.00");
  assert.equal(state.ledger[0].entryType, "PAYMENT");
  const reversed = createResponse();
  await handlers.reverse(request({ params: { id: "10", paymentId: String(recorded.body.payment.id) }, key: "reverse-key-123", body: { reason: "Bank confirmed the receipt was invalid." } }), reversed);
  assert.equal(reversed.statusCode, 200);
  assert.equal(state.invoice.paidAmount, "0.00");
  assert.equal(state.ledger[1].entryType, "REVERSAL");
  assert.equal(state.ledger[1].signedAmount, "-25.00");
  assert.equal(state.payments[0].verificationStatus, "REVERSED");
});

test("the owner can settle a historical pending payment without another administrator", async () => {
  const { prisma, state } = buildPrisma();
  const pending = await prisma.invoicePayment.create({ data: { invoiceId: 10, organizationId: 2, amount: "10.00", currency: "GHS", method: "CASH", recordedByUserId: 1, paymentDate: new Date("2026-10-18") } });
  const res = createResponse();
  await handlersFor(prisma).verify(request({ params: { id: "10", paymentId: String(pending.id) }, key: "verify-self-123" }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.payment.verificationStatus, "VERIFIED");
  assert.equal(res.body.invoice.paidAmount, 10);
  assert.equal(state.ledger.length, 1);
});

test("overpayment is rejected without leaving a pending record or changing accounting", async () => {
  const { prisma, state } = buildPrisma();
  const handler = handlersFor(prisma).record;
  const res = createResponse();
  await handler(request({ params: { id: "10" }, body: { amount: "101.00", method: "CASH" } }), res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "OVERPAYMENT");
  assert.equal(state.payments.length, 0);
  assert.equal(state.claims.length, 0);
  assert.equal(state.ledger.length, 0);
  assert.equal(state.invoice.paidAmount, "0.00");
  assert.equal(state.accounting, null);
});

test("full settlement and partial settlement use the same owner and ledger", async () => {
  const { prisma, state } = buildPrisma();
  const handler = handlersFor(prisma).record;
  for (const [amount, key] of [["40.00", "part-key-123"], ["60.00", "final-key-123"]]) {
    const res = createResponse();
    await handler(request({ params: { id: "10" }, key, body: { amount, method: "CASH" } }), res);
    assert.equal(res.statusCode, 201);
  }
  assert.equal(state.invoice.status, "PAID");
  assert.equal(state.invoice.paidAmount, "100.00");
  assert.equal(state.accounting.amount, "100.00");
  assert.equal(state.ledger.length, 2);
});

test("the payment migration is additive, constrained, and protects posted ledger entries", async () => {
  const migration = await readFile(new URL("../../prisma/migrations/20261018090000_add_immutable_invoice_payment_ledger/migration.sql", import.meta.url), "utf8");
  assert.match(migration, /CREATE TABLE "InvoicePayment"/);
  assert.match(migration, /CREATE TABLE "InvoicePaymentLedgerEntry"/);
  assert.match(migration, /PaymentIdempotencyClaim_organizationId_operation_idempotencyKey_key/);
  assert.match(migration, /InvoicePayment_organizationId_externalReferenceKey_key/);
  assert.match(migration, /FOR UPDATE|immutable/i);
  assert.match(migration, /InvoicePaymentLedgerEntry_no_update/);
  assert.match(migration, /InvoicePaymentLedgerEntry_no_delete/);
  assert.doesNotMatch(migration, /UPDATE "Invoice" SET|DELETE FROM "Invoice"|TRUNCATE/i);
});

test("manual recording cannot post a managed Paystack reference under any payment method", async () => {
  const { prisma, state } = buildPrisma();
  for (const method of ["CASH", "MOBILE_MONEY", "BANK_TRANSFER", "CARD_GATEWAY", "OTHER"]) {
    const res = createResponse();
    await handlersFor(prisma).record(request({ params: { id: "10" }, body: {
      amount: "10.00", method, provider: "Paystack", externalReference: "dev-" + "A".repeat(64),
    } }), res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "PROVIDER_VERIFICATION_REQUIRED");
  }
  assert.equal(state.payments.length, 0);
  assert.equal(state.ledger.length, 0);
});

test("managed Paystack payments cannot be manually verified or reversed", async () => {
  const { prisma, state } = buildPrisma();
  const payment = await prisma.invoicePayment.create({ data: {
    invoiceId: 10, organizationId: 2, method: "CARD_GATEWAY", provider: "Paystack",
    externalReference: "DEV-" + "a".repeat(64), amount: "10.00", currency: "GHS", recordedByUserId: 1,
  } });
  for (const operation of ["verify", "reject", "reverse"]) {
    const res = createResponse();
    await handlersFor(prisma)[operation](request({ params: { id: "10", paymentId: String(payment.id) }, body: { reason: "Manual correction" } }), res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "PROVIDER_VERIFICATION_REQUIRED");
  }
  assert.equal(state.ledger.length, 0);
});


for (const [status, code, message] of [
  ["PENDING", "PAYMENT_LINK_PENDING", /verify or cancel the outstanding paystack payment link/i],
  ["NEEDS_REVIEW", "PAYMENT_REVIEW_PENDING", /resolve the paystack payment awaiting review/i],
]) {
  test(`manual payments are refused while a Paystack link is ${status.toLowerCase()}`, async () => {
    const { prisma, state } = buildPrisma();
    state.intents.push({ id: 1, invoiceId: 10, organizationId: 2, status });
    const res = createResponse();
    await handlersFor(prisma).record(request({ params: { id: "10" }, body: { amount: "25.00", currency: "GHS", method: "BANK_TRANSFER", externalReference: "BANK-9", paidAt: "2026-10-18" } }), res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, code);
    assert.match(res.body.error, message);
    assert.equal(state.payments.length, 0);
    assert.equal(state.ledger.length, 0);
    assert.equal(state.claims.length, 0);
    assert.equal(state.invoice.paidAmount, "0.00");
  });
}

test("retired or settled Paystack links do not block manual payments, and other invoices are unaffected", async () => {
  const { prisma, state } = buildPrisma();
  state.intents.push(
    ...["SETTLED", "REFUNDED", "CANCELLED", "EXPIRED", "FAILED"].map((status, index) => ({ id: index + 1, invoiceId: 10, organizationId: 2, status })),
    { id: 9, invoiceId: 11, organizationId: 2, status: "PENDING" },
    { id: 10, invoiceId: 10, organizationId: 3, status: "PENDING" },
  );
  const res = createResponse();
  await handlersFor(prisma).record(request({ params: { id: "10" }, body: { amount: "25.00", currency: "GHS", method: "BANK_TRANSFER", externalReference: "BANK-8", paidAt: "2026-10-18" } }), res);
  assert.equal(res.statusCode, 201);
  assert.equal(state.invoice.paidAmount, "25.00");
});

test("verifying a pending manual payment is refused while a Paystack link is outstanding", async () => {
  const { prisma, state } = buildPrisma();
  state.payments.push({ id: 7, invoiceId: 10, organizationId: 2, verificationStatus: "PENDING_VERIFICATION", amount: "25.00", currency: "GHS", method: "CASH", externalReference: null, transactionId: "payment-7", recordedByUserId: 1 });
  state.intents.push({ id: 1, invoiceId: 10, organizationId: 2, status: "PENDING" });
  const res = createResponse();
  await handlersFor(prisma).verify(request({ params: { id: "10", paymentId: "7" } }), res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "PAYMENT_LINK_PENDING");
  assert.equal(state.payments[0].verificationStatus, "PENDING_VERIFICATION");
  assert.equal(state.ledger.length, 0);
});
