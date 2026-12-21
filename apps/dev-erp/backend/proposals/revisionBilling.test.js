import test from "node:test";
import assert from "node:assert/strict";
import { calculateRevisionBilling, loadEarlierAcceptedVersions } from "./revisionBilling.js";

const version = { id: 9, proposalId: 5, versionNumber: 3, currency: "GHS", customerEmail: "client@example.com" };
const invoice = (overrides = {}) => ({ id: 71, invoiceNumber: "INV-71", currency: "GHS", status: "SENT", total: 2500, paidAmount: 2000, billingScheduleItem: { type: "DEPOSIT" }, ...overrides });
const previous = (invoices = [invoice()], overrides = {}) => ({ id: 8, currency: "GHS", customerEmail: "client@example.com", billingSchedule: [], invoices, ...overrides });
const schedule = [{ type: "DEPOSIT", label: "Deposit", amount: 3250 }, { type: "BALANCE", label: "Balance", amount: 3250 }];

test("carry forward paid and billed amounts without charging the prior invoice again", () => {
  const result = calculateRevisionBilling(version, [previous()], 6500, schedule);
  assert.equal(result.previousPaid, 2000);
  assert.equal(result.previousOutstanding, 500);
  assert.equal(result.balanceDue, 4500);
  assert.equal(result.additionalInvoiceAmount, 4000);
  assert.deepEqual(result.billingSchedule.map((entry) => entry.amount), [750, 3250]);
  assert.equal(result.reconciliationRequired, false);
  assert.equal(result.invoices[0].invoiceNumber, "INV-71");
});

test("fully paid previous quote beyond revised total leaves credit for reconciliation", () => {
  const result = calculateRevisionBilling(version, [previous([invoice({ total: 7000, paidAmount: 7000, status: "PAID" })])], 6500, schedule);
  assert.equal(result.creditDue, 500);
  assert.equal(result.balanceDue, 0);
  assert.equal(result.additionalInvoiceAmount, 0);
  assert.deepEqual(result.billingSchedule, []);
});

test("lower quote with previous unpaid invoices must be reconciled before acceptance", () => {
  const result = calculateRevisionBilling(version, [previous([invoice({ total: 7000, paidAmount: 2000 })])], 6500, schedule);
  assert.equal(result.reconciliationRequired, true);
  assert.equal(result.balanceDue, 4500);
  assert.equal(result.additionalInvoiceAmount, 0);
});

test("recurring invoices do not reduce one-time scope and active recurring schedules need review", () => {
  const result = calculateRevisionBilling(version, [previous([invoice({ billingScheduleItem: { type: "RECURRING" } })], { billingSchedule: [{ type: "RECURRING", status: "ACTIVE" }] })], 6500, schedule);
  assert.equal(result.previousPaid, 0);
  assert.equal(result.recurringReviewRequired, true);
});

test("all earlier versions are counted once; void invoices without payment are excluded", () => {
  const result = calculateRevisionBilling(version, [previous(), previous([invoice(), invoice({ id: 72, total: 1000, paidAmount: 1000 }), invoice({ id: 73, status: "VOID", paidAmount: 0 })])], 6500, schedule);
  assert.equal(result.previousBilled, 3500);
  assert.equal(result.previousPaid, 3000);
  assert.equal(result.additionalInvoiceAmount, 3000);
});

test("different customer or currency does not disclose or allocate older payments", () => {
  for (const override of [{ customerEmail: "another@example.com" }, { currency: "USD" }]) {
    const result = calculateRevisionBilling(version, [previous(), previous([invoice()], override)], 6500, schedule);
    assert.equal(result.identityMismatch, true);
    assert.equal(result.invoices, undefined);
  }
});

test("earlier invoice query is proposal and tenant scoped", async () => {
  await loadEarlierAcceptedVersions({ proposalVersion: { findMany: async ({ where, select }) => {
    assert.equal(where.proposalId, 5);
    assert.equal(where.proposal.organizationId, 2);
    assert.deepEqual(where.versionNumber, { lt: 3 });
    assert.equal(where.status, "ACCEPTED");
    assert.equal(select.invoices.where.organizationId, 2);
    return [];
  } } }, version, 2);
});
