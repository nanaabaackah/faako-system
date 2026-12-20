import assert from "node:assert/strict";
import test from "node:test";
import { collectibleCents, issueCreditNote, netInvoiceTotal, parseCreditNoteRequest } from "./creditNotes.js";
import { calculateRevisionBilling } from "../proposals/revisionBilling.js";
import { buildInvoicePaymentSummary } from "./paymentSummary.js";

const baseInvoice = () => ({
  id: 5, organizationId: 7, invoiceNumber: "INV-202612-007-0001", status: "SENT", currency: "GHS",
  total: "1500.00", creditedAmount: "0.00", paidAmount: "1000.00", archivedAt: null,
});

const fakePrisma = ({ invoice = baseInvoice(), pendingVerification = "0.00", intents = [], existingNotes = [] } = {}) => {
  const state = { invoice, notes: [...existingNotes], audits: [], locks: [] };
  const matches = (where) => where.id === state.invoice.id
    && (where.organizationId === undefined || where.organizationId === state.invoice.organizationId);
  const tx = {
    $queryRawUnsafe: async (sql, ...args) => { state.locks.push([sql, ...args]); return []; },
    invoice: {
      findFirst: async ({ where }) => (matches(where) ? { ...state.invoice } : null),
      findUnique: async ({ where }) => (where.id === state.invoice.id ? { ...state.invoice } : null),
      update: async ({ data }) => { state.invoice = { ...state.invoice, ...data }; return { ...state.invoice }; },
    },
    invoicePayment: { aggregate: async () => ({ _sum: { amount: pendingVerification } }) },
    devErpPaystackPaymentIntent: {
      findFirst: async ({ where }) => intents.find((intent) => where.status.in.includes(intent.status)) ?? null,
    },
    invoiceCreditNote: {
      findMany: async () => state.notes.map(({ creditNoteNumber }) => ({ creditNoteNumber })),
      findUnique: async ({ where }) => state.notes.find((note) => note.idempotencyKey === where.organizationId_idempotencyKey.idempotencyKey) ?? null,
      create: async ({ data }) => { const note = { id: state.notes.length + 1, ...data }; state.notes.push(note); return note; },
    },
    auditLog: { create: async ({ data }) => { state.audits.push(data); return data; } },
  };
  return { state, prisma: { ...tx, $transaction: async (work) => work(tx) } };
};

const request = (overrides = {}) => parseCreditNoteRequest({ amount: "300.00", reason: "Proposal amended to 1,200", ...overrides }, "credit-key-0001");
const issuedAt = () => new Date("2026-12-20T10:00:00Z");
const where = { id: 5, organizationId: 7, archivedAt: null };

test("parseCreditNoteRequest validates amount, reason and idempotency key", () => {
  assert.equal(request().amountCents, 30000n);
  assert.throws(() => parseCreditNoteRequest({ amount: "0", reason: "abc" }, "credit-key-0001"), /greater than 0/);
  assert.throws(() => parseCreditNoteRequest({ amount: "10.005", reason: "abc" }, "credit-key-0001"), /two decimal/);
  assert.throws(() => parseCreditNoteRequest({ amount: "-5", reason: "abc" }, "credit-key-0001"), /greater than 0/);
  assert.throws(() => parseCreditNoteRequest({ amount: "5", reason: " " }, "credit-key-0001"), /reason/);
  assert.throws(() => parseCreditNoteRequest({ amount: "5", reason: "abc" }, "short"), /Idempotency-Key/);
});

test("a downward amendment credit reduces the unpaid balance and is audited", async () => {
  const { prisma, state } = fakePrisma();
  const result = await issueCreditNote({ prisma, invoiceWhere: where, request: request(), userId: 3, now: issuedAt, auditContext: { requestId: "req-9" } });
  assert.equal(result.status, 201);
  assert.equal(result.note.creditNoteNumber, "CN-202612-007-0001");
  assert.equal(result.note.amount, "300.00");
  assert.equal(state.invoice.creditedAmount, "300.00");
  assert.equal(state.invoice.status, "SENT");
  assert.equal(collectibleCents(state.invoice), 20000n);
  assert.equal(netInvoiceTotal(state.invoice), 1200);
  assert.ok(state.locks.some(([sql]) => /"Invoice".*FOR UPDATE/.test(sql)));
  assert.ok(state.locks.some(([sql]) => /"Organization".*FOR UPDATE/.test(sql)));
  const [audit] = state.audits;
  assert.equal(audit.action, "INVOICE_CREDIT_NOTE_ISSUED");
  assert.equal(audit.requestId, "req-9");
  assert.deepEqual([audit.metadata.balanceBefore, audit.metadata.balanceAfter], ["500.00", "200.00"]);
  assert.equal(JSON.stringify(audit).includes("Proposal amended"), false, "free-text reason stays on the credit note");
});

test("credits beyond the unpaid balance, net of payments awaiting verification, are refused", async () => {
  const { prisma, state } = fakePrisma({ pendingVerification: "300.00" });
  const result = await issueCreditNote({ prisma, invoiceWhere: where, request: request({ amount: "250.00" }), userId: 3, now: issuedAt });
  assert.equal(result.status, 409);
  assert.equal(result.body.code, "CREDIT_EXCEEDS_BALANCE");
  assert.match(result.body.error, /GHS 200\.00/);
  assert.equal(state.notes.length, 0);
});

test("fully crediting the remainder settles a part-paid invoice and voids an unpaid one", async () => {
  const paid = fakePrisma();
  await issueCreditNote({ prisma: paid.prisma, invoiceWhere: where, request: request({ amount: "500.00" }), userId: 3, now: issuedAt });
  assert.equal(paid.state.invoice.status, "PAID");
  assert.equal(paid.state.invoice.paidAt.toISOString(), "2026-12-20T10:00:00.000Z");

  const unpaid = fakePrisma({ invoice: { ...baseInvoice(), paidAmount: "0.00" } });
  await issueCreditNote({ prisma: unpaid.prisma, invoiceWhere: where, request: request({ amount: "1500.00" }), userId: 3, now: issuedAt });
  assert.equal(unpaid.state.invoice.status, "VOID");
  assert.equal(unpaid.state.invoice.paidAt, null);
});

test("credit notes are refused for inactive invoices, pending links and payments in review", async () => {
  for (const status of ["DRAFT", "QUOTATION", "PAID", "VOID", "DECLINED"]) {
    const { prisma } = fakePrisma({ invoice: { ...baseInvoice(), status } });
    const result = await issueCreditNote({ prisma, invoiceWhere: where, request: request(), userId: 3, now: issuedAt });
    assert.equal(result.body.code, "INVOICE_NOT_CREDITABLE", status);
  }
  for (const [status, code] of [["PENDING", "PAYMENT_LINK_PENDING"], ["NEEDS_REVIEW", "PAYMENT_REVIEW_PENDING"]]) {
    const { prisma, state } = fakePrisma({ intents: [{ status }] });
    const result = await issueCreditNote({ prisma, invoiceWhere: where, request: request(), userId: 3, now: issuedAt });
    assert.equal(result.status, 409);
    assert.equal(result.body.code, code);
    assert.equal(state.notes.length, 0);
  }
});

test("another organization's invoice is not found", async () => {
  const { prisma } = fakePrisma();
  const result = await issueCreditNote({ prisma, invoiceWhere: { ...where, organizationId: 8 }, request: request(), userId: 3, now: issuedAt });
  assert.equal(result.status, 404);
});

test("retrying with the same key replays; a different request with the same key conflicts", async () => {
  const { prisma, state } = fakePrisma();
  await issueCreditNote({ prisma, invoiceWhere: where, request: request(), userId: 3, now: issuedAt });
  const replay = await issueCreditNote({ prisma, invoiceWhere: where, request: request(), userId: 3, now: issuedAt });
  assert.equal(replay.status, 200);
  assert.equal(replay.replay, true);
  assert.equal(state.notes.length, 1);
  assert.equal(state.invoice.creditedAmount, "300.00");
  const conflict = await issueCreditNote({ prisma, invoiceWhere: where, request: request({ amount: "100.00" }), userId: 3, now: issuedAt });
  assert.equal(conflict.body.code, "IDEMPOTENCY_CONFLICT");
});

test("credit note numbers continue from the highest in the month", async () => {
  const { prisma } = fakePrisma({ existingNotes: [{ creditNoteNumber: "CN-202612-007-0004", idempotencyKey: "other-key-1" }] });
  const result = await issueCreditNote({ prisma, invoiceWhere: where, request: request(), userId: 3, now: issuedAt });
  assert.equal(result.note.creditNoteNumber, "CN-202612-007-0005");
});

test("payment summary and amendment carry-forward use the credited total", () => {
  assert.deepEqual(
    buildInvoicePaymentSummary({ total: 1500, paidAmount: 1000, creditedAmount: 300 }),
    { paidAmount: 1000, creditedAmount: 300, netTotal: 1200, balanceDue: 200, paymentStatus: buildInvoicePaymentSummary({ total: 1200, paidAmount: 1000 }).paymentStatus },
  );
  const previous = (creditedAmount) => [{
    currency: "GHS", customerEmail: "client@example.invalid", billingSchedule: [],
    invoices: [{ id: 1, invoiceNumber: "INV-1", currency: "GHS", status: "SENT", total: 1500, creditedAmount, paidAmount: 1000, archivedAt: null, billingScheduleItem: { type: "DEPOSIT" } }],
  }];
  const version = { currency: "GHS", customerEmail: "client@example.invalid" };
  const schedule = [{ type: "DEPOSIT", amount: 1200 }];
  // Audit scenario 3: paid 1,000 of 1,500, revised to 1,200.
  assert.equal(calculateRevisionBilling(version, previous(0), 1200, schedule).reconciliationRequired, true);
  const credited = calculateRevisionBilling(version, previous(300), 1200, schedule);
  assert.equal(credited.reconciliationRequired, false);
  assert.equal(credited.previousBilled, 1200);
  assert.equal(credited.previousOutstanding, 200);
  assert.equal(credited.additionalInvoiceAmount, 0);
  assert.deepEqual(credited.billingSchedule, []);
});
