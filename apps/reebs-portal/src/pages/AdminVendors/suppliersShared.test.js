import assert from "node:assert/strict";
import test from "node:test";
import {
  EMPTY_SUPPLIER_FORM,
  changedSupplierFields,
  formatLeadTime,
  parseSuppliedItemsText,
  toSupplierForm,
  toSupplierPayload,
} from "./suppliersShared.js";

const supplier = {
  name: "Accra Party Supplies",
  contactName: "Kofi",
  email: "kofi@example.com",
  phone: "020 000 0000",
  leadTimeDays: 3,
  suppliedItems: ["balloons", "foil balloon"],
  notes: "Pays on delivery",
  bankName: "Bank",
  bankAccount: "\u2022\u2022\u2022\u2022 0000",
};

test("an edit sends only the fields that changed", () => {
  const baseline = toSupplierForm(supplier);
  const form = { ...baseline, phone: " 024 111 1111 ", notes: "Pays on delivery" };
  assert.deepEqual(changedSupplierFields(form, baseline), { phone: "024 111 1111" });
  assert.deepEqual(changedSupplierFields(baseline, baseline), {});
});

test("masked payment details never fill the form, and payment fields are sent only once revealed", () => {
  const baseline = toSupplierForm(supplier);
  assert.equal(baseline.bankAccount, "", "the masked number is not copied into the form");
  const form = { ...baseline, bankAccount: "1111111111" };
  assert.deepEqual(changedSupplierFields(form, baseline), {}, "not revealed: not sent");

  const revealed = toSupplierForm(supplier, { bankName: "Bank", bankAccount: "0012345678", mobileMoneyNumber: "" });
  const edited = { ...revealed, bankAccount: "1111111111" };
  assert.deepEqual(changedSupplierFields(edited, revealed, { includePayment: true }), { bankAccount: "1111111111" });
});

test("supplied items and lead time are tidied for the API", () => {
  assert.deepEqual(parseSuppliedItemsText("Balloons\nballoons, Ribbon\n\n"), ["Balloons", "Ribbon"]);
  assert.equal(toSupplierPayload({ ...EMPTY_SUPPLIER_FORM, leadTimeDays: "" }).leadTimeDays, null);
  assert.equal(toSupplierPayload({ ...EMPTY_SUPPLIER_FORM, leadTimeDays: "14" }).leadTimeDays, 14);
  assert.equal(formatLeadTime(null), "Not set");
  assert.equal(formatLeadTime(0), "0 days");
  assert.equal(formatLeadTime(1), "1 day");
});
