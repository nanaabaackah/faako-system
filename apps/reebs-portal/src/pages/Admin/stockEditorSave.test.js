import assert from "node:assert/strict";
import test from "node:test";

import {
  buildExpectedValues,
  describeStaleFields,
  isStaleEditResponse,
  mergeOwnEdits,
  shouldScheduleAutosave,
} from "./stockEditorSave.js";

const loadedItem = {
  id: 7,
  name: "Gold balloons",
  description: null,
  price: "10.00",
  purchasePriceGhs: "4.00",
  saleValue: null,
  imageUrl: "https://example.com/fallback.png",
  itemType: "STANDARD",
  showOnWebsite: true,
  unit: "each",
  ownership: "owned",
  sourceCategoryId: 19,
};

test("RB-04: expected values are the loaded values, without the fallback image or item type", () => {
  const expected = buildExpectedValues(loadedItem, { vendorIds: ["3", 5] });
  assert.equal(expected.name, "Gold balloons");
  assert.equal(expected.price, "10.00");
  assert.equal(expected.showOnWebsite, true);
  assert.deepEqual(expected.vendorIds, [3, 5]);
  assert.equal("imageUrl" in expected, false);
  assert.equal("itemType" in expected, false);
});

test("RB-08: expected values carry costs only for users who can see them", () => {
  assert.equal("purchasePriceGhs" in buildExpectedValues(loadedItem), false);
  const withCost = buildExpectedValues(loadedItem, { canViewCost: true });
  assert.equal(withCost.purchasePriceGhs, "4.00");
  assert.equal(withCost.saleValue, null);
  assert.equal(buildExpectedValues(null), undefined);
});

test("RB-04: autosave does not retry a form that just failed", () => {
  assert.equal(shouldScheduleAutosave({ signature: "b", baseline: "a", failedSignature: "" }), true);
  assert.equal(shouldScheduleAutosave({ signature: "b", baseline: "a", failedSignature: "b" }), false);
  assert.equal(shouldScheduleAutosave({ signature: "c", baseline: "a", failedSignature: "b" }), true, "a new edit retries");
  assert.equal(shouldScheduleAutosave({ signature: "a", baseline: "a", failedSignature: "" }), false, "nothing to save");
  assert.equal(shouldScheduleAutosave({ signature: "a", baseline: "", failedSignature: "" }), false, "no baseline yet");
});

test("RB-04: a stale edit is recognised and described in words", () => {
  assert.equal(isStaleEditResponse(409, { code: "STALE_EDIT" }), true);
  assert.equal(isStaleEditResponse(409, { code: "INVALID_STOCK_ADJUSTMENT" }), false);
  assert.equal(isStaleEditResponse(200, { code: "STALE_EDIT" }), false);
  assert.equal(describeStaleFields(["price"]), "price");
  assert.equal(describeStaleFields(["price", "showOnWebsite", "vendorIds"]), "price, show on website and suppliers");
});

test("RB-04: after a conflict the user's other edits are kept and the conflicting field takes the latest value", () => {
  const loadedForm = { id: 7, name: "Gold balloons", price: 10, description: "", showOnWebsite: true, sourceCategoryId: "19", sourceCategoryCode: "PARTY", sourceCategoryName: "Party" };
  const editedForm = { ...loadedForm, name: "Gold balloons (12)", price: 11, sourceCategoryId: "20", sourceCategoryCode: "DECOR", sourceCategoryName: "Decor" };
  const latestForm = { ...loadedForm, price: 12, showOnWebsite: false };

  const { form, kept } = mergeOwnEdits({ latestForm, loadedForm, editedForm, conflictFields: ["price"] });
  assert.equal(form.price, 12, "someone else's price wins");
  assert.equal(form.showOnWebsite, false, "their visibility change is shown");
  assert.equal(form.name, "Gold balloons (12)", "my name edit is kept");
  assert.equal(form.sourceCategoryCode, "DECOR", "a product choice keeps its code and name");
  assert.deepEqual(kept.sort(), ["name", "sourceCategoryId"]);
});
