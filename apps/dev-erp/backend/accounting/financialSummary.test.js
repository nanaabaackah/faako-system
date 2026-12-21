import assert from "node:assert/strict";
import test from "node:test";
import { isInvoiceOverdue } from "../../shared/invoiceOverdue.js";
import { createAccountingRowLoader } from "./accountingRows.js";
import { createFinancialSummary, summarizeAccountingRows } from "./financialSummary.js";

const at = (value) => new Date(value);
const now = at("2026-12-21T12:00:00Z");
const org = { id: 7, name: "Faako", slug: "faako" };
const entry = (id, values) => ({ id, organizationId: 7, organization: org, type: "REVENUE", status: "PAID", currency: "GHS", amount: 0, paidAt: null, dueAt: null, createdAt: at("2026-01-01"), archivedAt: null, ...values });
const invoice = (id, values) => ({
  id, organizationId: 7, organization: org, invoiceNumber: `INV-${id}`, status: "SENT", currency: "GHS", total: 100, paidAmount: 0, creditedAmount: 0,
  legacyPaidAmount: 0, paymentLedgerActivatedAt: at("2026-11-01"), paymentLedgerEntries: [], dueDate: at("2027-01-15"), issueDate: at("2026-11-01"), createdAt: at("2026-11-01"), archivedAt: null, ...values,
});
const payment = (id, signedAmount, effectiveAt) => ({ id, signedAmount, effectiveAt: at(effectiveAt), entryType: signedAmount < 0 ? "REFUND" : "PAYMENT", status: "POSTED" });

const manual = [
  entry(1, { amount: 40, paidAt: at("2026-12-05") }),
  entry(2, { amount: 10, currency: "CAD", paidAt: at("2026-12-06") }),
  entry(3, { amount: 500, paidAt: at("2026-06-01") }),
  entry(4, { type: "EXPENSE", amount: 15, paidAt: at("2026-12-07") }),
  entry(5, { type: "EXPENSE", status: "PENDING", amount: 25, dueAt: at("2026-10-01") }),
  // Typed in for an invoice that records its own payments, so not counted twice.
  entry(6, { amount: 60, paidAt: at("2026-12-08"), invoiceNumber: "INV-1", source: "INVOICE_PAYMENT" }),
  // Same number in another organisation is a different invoice.
  entry(7, { organizationId: 8, amount: 5, paidAt: at("2026-12-08"), invoiceNumber: "INV-1" }),
];
const invoices = [
  invoice(1, { paidAmount: 60, creditedAmount: 10, legacyPaidAmount: 20, dueDate: at("2026-10-15"), paymentLedgerEntries: [payment(1, 50, "2026-12-08"), payment(2, -10, "2026-12-09")] }),
  invoice(2, { total: 80, status: "ACCEPTED" }),
];
const loader = createAccountingRowLoader({
  prisma: {
    accountingEntry: { findMany: async () => manual },
    invoice: { findMany: async ({ include }) => {
      const { gte, lte } = include.paymentLedgerEntries.where.effectiveAt;
      return invoices.map((row) => ({ ...row, paymentLedgerEntries: row.paymentLedgerEntries.filter(({ effectiveAt }) => effectiveAt >= gte && effectiveAt <= lte) }));
    } },
    organization: { findUnique: async () => org },
  },
  fetchSubscriptionEntries: async ({ start, end }) => ({
    status: "ok",
    entries: ["2026-12-10", "2026-03-01"].filter((date) => at(date) >= start && at(date) <= end).map((date) => ({ id: `faako:${date}`, type: "REVENUE", status: "PAID", currency: "GHS", amount: 30, paidAt: `${date}T00:00:00.000Z`, createdAt: null })),
  }),
  subscriptionOrgSlug: "faako",
});
const scope = { organizationFilter: {}, includeAllOrganizations: true };
const summary = createFinancialSummary({ loadAccountingRows: loader, refreshRate: async () => {}, getRate: () => 8, now: () => now });
const RANGES = { mtd: at("2026-12-01"), year: at("2026-01-01"), all: new Date(0) };

test("Dashboard totals reconcile with Accounting's rows for every period", async () => {
  for (const [name, start] of Object.entries(RANGES)) {
    const totals = await summary(scope, { start, end: now });
    const rows = await loader({ ...scope, start, end: now, now });
    const accounting = summarizeAccountingRows(rows.entries, 8);
    assert.equal(totals.ghs.paidRevenue, accounting.ghs.paidRevenue, name);
    assert.equal(totals.ghs.paidExpenses, accounting.ghs.paidExpenses, name);
    assert.deepEqual(totals.currencies.map(({ currency, paidRevenue }) => [currency, paidRevenue]), accounting.currencies.map(({ currency, paidRevenue }) => [currency, paidRevenue]), name);
  }
  // 40 + (10 CAD x 8) + 5 + (50 - 10) + 30
  assert.equal((await summary(scope, { start: RANGES.mtd, end: now })).ghs.paidRevenue, 195);
});

test("money still owed ignores the period and subtracts credit notes", async () => {
  for (const start of Object.values(RANGES)) {
    const { ghs, counts } = await summary(scope, { start, end: now });
    assert.equal(ghs.openReceivables, 30 + 80);
    assert.equal(counts.openReceivables, 2);
    assert.equal(ghs.pendingPayables, 25);
  }
});

test("currencies stay separate and conversion is declared only when used", () => {
  const cad = summarizeAccountingRows([{ type: "REVENUE", status: "PAID", currency: "CAD", amount: 10 }, { type: "REVENUE", status: "PAID", currency: "GHS", amount: 1 }], 8);
  assert.deepEqual(cad.currencies.map(({ currency, paidRevenue }) => [currency, paidRevenue]), [["CAD", 10], ["GHS", 1]]);
  assert.equal(cad.ghs.paidRevenue, 81);
  assert.equal(cad.conversion.applied, true);
  assert.equal(summarizeAccountingRows([{ type: "REVENUE", status: "PAID", currency: "GHS", amount: 1 }], 8).conversion.applied, false);
});

test("subscription revenue is limited to its own organisation", async () => {
  const rows = (organizationId) => loader({ organizationFilter: { organizationId }, includeAllOrganizations: false, organizationId, start: RANGES.all, end: now, now });
  assert.equal((await rows(7)).sourceCounts.faako, 2);
  assert.equal((await rows(8)).sourceCounts.faako, 0);
});

test("an invoice is overdue the day after its due date, while money is owed", () => {
  const overdue = (values, date = "2026-12-21T12:00:00Z") => isInvoiceOverdue({ status: "SENT", dueDate: "2026-12-20T00:00:00Z", balanceDue: 10, ...values }, at(date));
  assert.equal(overdue({}), true);
  assert.equal(overdue({}, "2026-12-20T23:00:00Z"), false);
  assert.equal(overdue({ balanceDue: 0 }), false);
  assert.equal(overdue({ dueDate: null }), false);
  assert.equal(overdue({ status: "OVERDUE", dueDate: null }), true);
  for (const status of ["DRAFT", "QUOTATION", "VOID", "DECLINED"]) assert.equal(overdue({ status }), false);
});
