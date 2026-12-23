import test from "node:test";
import assert from "node:assert/strict";
import { normalizeWaterPaymentMethod, defaultNewWaterPaymentStatus } from "./waterPayments.js";

test("Water recognizes provider Mobile Money labels without classifying them as cash", () => {
  for (const method of ["momo", "MoMo", "Mobile Money", "mobile_money", "mobile-money"]) {
    assert.equal(normalizeWaterPaymentMethod(method), "momo");
    assert.equal(defaultNewWaterPaymentStatus(method), "pending");
  }
});

test("new Water collections default to paid cash, unconfirmed MoMo and unpaid credit", () => {
  assert.equal(defaultNewWaterPaymentStatus("cash"), "paid");
  for (const method of ["credit", "Pay later", "paylater"]) {
    assert.equal(normalizeWaterPaymentMethod(method), "credit");
    assert.equal(defaultNewWaterPaymentStatus(method), "unpaid");
  }
});

test("a receipt fills the chosen lines in order, each up to its balance, and reports the rest", async () => {
  const { allocateWaterReceipt } = await import("./waterPayments.js");
  const lines = [{ id: 4, balanceDueCents: 10000 }, { id: 3, balanceDueCents: 6000 }, { id: 9, balanceDueCents: 0 }];
  assert.deepEqual(allocateWaterReceipt(15000, lines), {
    allocations: [{ saleId: 4, amountCents: 10000 }, { saleId: 3, amountCents: 5000 }], remainderCents: 0,
  });
  assert.deepEqual(allocateWaterReceipt(20000, lines).remainderCents, 4000);
  assert.deepEqual(allocateWaterReceipt(0, lines), { allocations: [], remainderCents: 0 });
});

test("pay-later orders are due after the credit terms; other methods and legacy orders have no due date", async () => {
  const { resolveWaterDueDate, isWaterOrderOverdue, WATER_DEFAULT_CREDIT_TERMS_DAYS } = await import("./waterPayments.js");
  assert.equal(WATER_DEFAULT_CREDIT_TERMS_DAYS, 14);
  assert.equal(resolveWaterDueDate("2026-12-20T00:00:00.000Z", "credit"), "2027-01-03");
  assert.equal(resolveWaterDueDate("2026-12-20", "pay later"), "2027-01-03");
  assert.equal(resolveWaterDueDate("2026-12-20", "credit", 30), "2027-01-19");
  assert.equal(resolveWaterDueDate("2026-12-20", "cash"), null);
  assert.equal(resolveWaterDueDate("2026-12-20", "momo"), null);
  assert.equal(resolveWaterDueDate("not a date", "credit"), null);
  const today = "2027-01-04";
  assert.equal(isWaterOrderOverdue({ dueDate: "2027-01-03", balanceDueCents: 500 }, today), true);
  assert.equal(isWaterOrderOverdue({ dueDate: "2027-01-04", balanceDueCents: 500 }, today), false);
  assert.equal(isWaterOrderOverdue({ dueDate: "2027-01-03", balanceDueCents: 0 }, today), false);
  assert.equal(isWaterOrderOverdue({ dueDate: null, balanceDueCents: 500 }, today), false);
});
