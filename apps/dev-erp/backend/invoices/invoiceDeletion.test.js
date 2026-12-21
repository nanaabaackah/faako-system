import assert from "node:assert/strict";
import test from "node:test";
import { deleteDraftInvoice, findInvoiceDeletionBlocker, invoiceDeletionSnapshot } from "./invoiceDeletion.js";

const draft = {
  id: 4, organizationId: 7, invoiceNumber: "INV-4", status: "DRAFT", currency: "GHS", total: "120.00",
  issueDate: new Date("2026-12-01T00:00:00Z"), paidAmount: "0.00", legacyPaidAmount: null, paymentLedgerActivatedAt: null,
  proposalVersionId: null, billingScheduleItemId: null, generationKey: null, clientName: "Client", clientEmail: "client@example.invalid",
};
const client = (counts = {}) => {
  const seen = [];
  const counter = (name) => ({ count: async ({ where }) => { seen.push({ name, where }); return counts[name] || 0; } });
  return {
    seen,
    invoicePayment: counter("payments"), invoicePaymentLedgerEntry: counter("ledger"), paymentIdempotencyClaim: counter("claims"),
    devErpPaystackPaymentIntent: counter("links"), accountingEntry: counter("accounting"),
  };
};

test("an unused draft has no deletion blocker and every check is organization-scoped", async () => {
  const c = client();
  assert.equal(await findInvoiceDeletionBlocker(c, draft), null);
  assert.equal(c.seen.length, 5);
  for (const { where } of c.seen) assert.equal(where.organizationId, 7);
  assert.equal(c.seen.find(item => item.name === "accounting").where.invoiceNumber, "INV-4");
});

test("issued, proposal-linked, paid or referenced invoices cannot be deleted", async () => {
  const cases = [
    [{ status: "SENT" }, {}, "INVOICE_NOT_DRAFT"],
    [{ status: "VOID" }, {}, "INVOICE_NOT_DRAFT"],
    [{ status: "QUOTATION" }, {}, "INVOICE_NOT_DRAFT"],
    [{ proposalVersionId: 3 }, {}, "PROPOSAL_LINKED"],
    [{ billingScheduleItemId: 9 }, {}, "PROPOSAL_LINKED"],
    [{ generationKey: "proposal:3:1" }, {}, "PROPOSAL_LINKED"],
    [{ paidAmount: "0.01" }, {}, "PAYMENT_HISTORY_EXISTS"],
    [{ legacyPaidAmount: "5.00" }, {}, "PAYMENT_HISTORY_EXISTS"],
    [{ paymentLedgerActivatedAt: new Date() }, {}, "PAYMENT_HISTORY_EXISTS"],
    [{}, { payments: 1 }, "PAYMENT_HISTORY_EXISTS"],
    [{}, { ledger: 1 }, "PAYMENT_HISTORY_EXISTS"],
    [{}, { claims: 1 }, "PAYMENT_HISTORY_EXISTS"],
    [{}, { links: 1 }, "PAYMENT_HISTORY_EXISTS"],
    [{}, { accounting: 1 }, "ACCOUNTING_HISTORY_EXISTS"],
  ];
  for (const [changes, counts, code] of cases) {
    const blocker = await findInvoiceDeletionBlocker(client(counts), { ...draft, ...changes });
    assert.equal(blocker?.code, code, JSON.stringify(changes) + JSON.stringify(counts));
    assert.match(blocker.error, /archive/i);
  }
});

test("deletion locks the row, rechecks, and returns a snapshot without client contact details", async () => {
  const calls = [];
  const build = (invoice, counts = {}) => {
    const tx = {
      ...client(counts),
      $queryRawUnsafe: async (sql, ...args) => { calls.push({ sql, args }); return []; },
      invoice: {
        findFirst: async ({ where }) => (invoice && where.id === invoice.id && where.organizationId === invoice.organizationId ? invoice : null),
        delete: async ({ where }) => { calls.push({ deleted: where.id }); return invoice; },
      },
      invoiceLineItem: { deleteMany: async () => ({ count: 2 }) },
    };
    return { $transaction: async (fn) => fn(tx) };
  };
  const ok = await deleteDraftInvoice({ prisma: build(draft), invoiceId: 4, organizationId: 7 });
  assert.equal(ok.status, 200);
  assert.match(calls[0].sql, /FOR UPDATE/);
  assert.deepEqual(calls[0].args, [4, 7]);
  assert.deepEqual(ok.snapshot, { invoiceNumber: "INV-4", status: "DRAFT", currency: "GHS", total: "120.00", issueDate: "2026-12-01", lineItemCount: 2 });
  assert.equal(JSON.stringify(ok.snapshot).includes("client"), false);

  calls.length = 0;
  const refused = await deleteDraftInvoice({ prisma: build({ ...draft, status: "SENT" }), invoiceId: 4, organizationId: 7 });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, "INVOICE_NOT_DRAFT");
  assert.equal(calls.some(call => call.deleted), false);

  const missing = await deleteDraftInvoice({ prisma: build(draft), invoiceId: 4, organizationId: 8 });
  assert.equal(missing.status, 404);
  assert.equal(invoiceDeletionSnapshot({ ...draft, issueDate: null }, 0).issueDate, null);
});
