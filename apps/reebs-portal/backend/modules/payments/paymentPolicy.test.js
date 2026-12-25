import assert from "node:assert/strict";
import test from "node:test";
import { canRecordManualPayment } from "./paymentPolicy.js";

test("manual payment permission is explicit and excludes operational-only roles", () => {
  assert.equal(canRecordManualPayment({ role: "admin" }), true);
  assert.equal(canRecordManualPayment({ role: "staff" }), true);
  assert.equal(canRecordManualPayment({ role: "water" }), false);
  // Manager and Driver are removed v1 roles whose labels read as Staff (25 Dec 2026).
  assert.equal(canRecordManualPayment({ role: "manager" }), canRecordManualPayment({ role: "staff" }));
  assert.equal(canRecordManualPayment({ role: "driver" }), canRecordManualPayment({ role: "staff" }));
});
