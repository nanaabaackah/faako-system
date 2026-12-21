import assert from "node:assert/strict";
import test from "node:test";
import { buildDatedInvoicePayments, invoiceAccountingKey, isInvoiceLedgerProjection } from "./invoicePaymentReporting.js";

const date = value => new Date(value + "T00:00:00Z");
const invoice = {
  id: 1, organizationId: 7, invoiceNumber: "INV-1",
  paidAmount: 100, legacyPaidAmount: 10, paymentLedgerActivatedAt: date("2026-11-01"),
  updatedAt: date("2026-12-10"),
  paymentLedgerEntries: [
    { id: 1, signedAmount: "40.00", entryType: "PAYMENT", status: "POSTED", effectiveAt: date("2026-11-08") },
    { id: 2, signedAmount: "60.00", entryType: "PAYMENT", status: "POSTED", effectiveAt: date("2026-12-02") },
    { id: 3, signedAmount: "-10.00", entryType: "REVERSAL", status: "POSTED", effectiveAt: date("2026-12-03") },
  ],
};
const sum = rows => rows.reduce((total, row) => total + row.amount, 0);

test("partial payments and reversals stay in their actual reporting periods", () => {
  assert.equal(sum(buildDatedInvoicePayments(invoice, { start: date("2026-11-01"), end: date("2026-11-30") })), 40);
  assert.equal(sum(buildDatedInvoicePayments(invoice, { start: date("2026-12-01"), end: date("2026-12-31") })), 50);
  const all = buildDatedInvoicePayments(invoice, { start: new Date(0), end: date("2026-12-31") });
  assert.equal(sum(all), 100);
  assert.equal(all.filter(row => row.isOpeningBalance).length, 1);
  assert.equal(new Set(all.map(row => row.id)).size, all.length);
});

test("non-ledger historical invoices retain their existing total", () => {
  const legacy = { ...invoice, paymentLedgerActivatedAt: null, paidAt: date("2026-12-02") };
  const rows = buildDatedInvoicePayments(legacy, { start: date("2026-12-01"), end: date("2026-12-31") });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 100);
});

test("projection deduplication is organization scoped and hides only allocated standalone revenue", () => {
  const keys = new Set([invoiceAccountingKey(invoice)]);
  assert.equal(isInvoiceLedgerProjection({ ...invoice, source: "INVOICE_PAYMENT" }, keys), true);
  assert.equal(isInvoiceLedgerProjection({ ...invoice, organizationId: 8, source: "INVOICE_PAYMENT" }, keys), false);
  assert.equal(isInvoiceLedgerProjection({ ...invoice, source: "PAYSTACK_STANDALONE" }, keys), true);
  assert.equal(isInvoiceLedgerProjection({ ...invoice, invoiceNumber: null, source: "PAYSTACK_STANDALONE" }, keys), false);
});

