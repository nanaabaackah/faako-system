import assert from "node:assert/strict";
import test from "node:test";
import { PAYMENT_LINK_PENDING, PAYMENT_REVIEW_PENDING, assertNoPendingPaystackLink, invoiceEditAffectsPendingLink } from "./pendingLinkGuard.js";

const invoice = { total: "100.00", currency: "GHS", organizationId: 7, status: "SENT" };
const next = (changes = {}) => ({ total: 100, currency: "GHS", organizationId: 7, status: "SENT", ...changes });

test("only edits that change what a pending link collects are flagged", () => {
  assert.equal(invoiceEditAffectsPendingLink({ invoice, next: next() }), false);
  for (const status of ["ACCEPTED", "OVERDUE"]) assert.equal(invoiceEditAffectsPendingLink({ invoice, next: next({ status }) }), false);
  for (const changes of [{ total: 100.01 }, { total: 90 }, { currency: "CAD" }, { organizationId: 8 }, { status: "VOID" }, { status: "DECLINED" }, { status: "DRAFT" }, { status: "QUOTATION" }, { status: "PAID" }]) {
    assert.equal(invoiceEditAffectsPendingLink({ invoice, next: next(changes) }), true, JSON.stringify(changes));
  }
});

test("the guard is scoped to the invoice and organization and distinguishes review from pending", async () => {
  const intents = [
    { invoiceId: 1, organizationId: 7, status: "SETTLED" },
    { invoiceId: 2, organizationId: 7, status: "PENDING" },
    { invoiceId: 3, organizationId: 7, status: "NEEDS_REVIEW" },
    { invoiceId: 4, organizationId: 8, status: "PENDING" },
  ];
  const client = { devErpPaystackPaymentIntent: { findFirst: async ({ where }) => intents.find(row => row.invoiceId === where.invoiceId && row.organizationId === where.organizationId && where.status.in.includes(row.status)) || null } };
  const check = (invoiceId, includeReview = false, organizationId = 7) => assertNoPendingPaystackLink(client, { invoiceId, organizationId, action: "do this", includeReview });
  await check(1, true);
  await check(4, true, 7);
  await check(3, false);
  await assert.rejects(check(2), error => error.status === 409 && error.code === PAYMENT_LINK_PENDING);
  await assert.rejects(check(3, true), error => error.status === 409 && error.code === PAYMENT_REVIEW_PENDING);
});
