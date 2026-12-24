import assert from "node:assert/strict";
import test from "node:test";
import { getWaterPaymentOptions, isWaterPaymentMethodEnabled, toWaterBusinessDay } from "./waterSettings.js";

test("cash is always offered; turned-off methods stay only on the orders that use them", () => {
  const settings = { paymentMethods: { cash: false, momo: false, credit: true } };
  assert.equal(isWaterPaymentMethodEnabled(settings, "cash"), true);
  assert.equal(isWaterPaymentMethodEnabled(settings, "momo"), false);
  assert.equal(isWaterPaymentMethodEnabled(null, "momo"), true, "defaults offer every method");
  assert.deepEqual(getWaterPaymentOptions(settings).map((option) => option.value), ["cash", "credit"]);
  assert.deepEqual(getWaterPaymentOptions(settings, "momo").map((option) => option.value), ["cash", "momo", "credit"]);
});

test("business days are Ghana calendar days", () => {
  assert.equal(toWaterBusinessDay("2026-12-24"), "2026-12-24");
  assert.equal(toWaterBusinessDay("2026-12-24T23:59:59.000Z"), "2026-12-24");
  assert.equal(toWaterBusinessDay("2026-12-25T00:30:00+01:00"), "2026-12-24");
  assert.equal(toWaterBusinessDay(""), null);
  assert.equal(toWaterBusinessDay("not a date"), null);
});
