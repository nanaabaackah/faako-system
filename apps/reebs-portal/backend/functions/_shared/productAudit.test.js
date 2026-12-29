import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  describeProductChanges,
  findStaleFields,
  hasProductChanges,
  parseExpectedValues,
  summarizeProductAudit,
  writeProductAudit,
} from "./productAudit.js";

// Stored row: money in cents. Saved row: money in currency units, as the API returns it.
const stored = {
  id: 7,
  sku: "BAL-001",
  name: "Gold balloons",
  price: 1000,
  purchasePriceGhs: 400,
  showOnWebsite: false,
  unit: "each",
  ownership: "owned",
  reorderLevel: 2,
  description: null,
};

test("RB-11: an unchanged save records nothing", () => {
  const diff = describeProductChanges(stored, {
    ...stored,
    price: "10.00",
    purchasePriceGhs: "4.00",
    description: "",
  });
  assert.equal(hasProductChanges(diff), false);
});

test("RB-11: price and visibility changes are recorded with before and after", () => {
  const diff = describeProductChanges(stored, { ...stored, price: "12.50", purchasePriceGhs: "4.00", showOnWebsite: true });
  assert.deepEqual(diff.changes, {
    price: { from: 1000, to: 1250 },
    showOnWebsite: { from: false, to: true },
  });
  assert.equal(
    summarizeProductAudit("PRODUCT_UPDATED", stored, diff),
    "Updated Gold balloons (BAL-001): price 10.00 → 12.50; shown on website."
  );
});

test("RB-08: a cost change is recorded by field name only, never the amount", () => {
  const diff = describeProductChanges(stored, { ...stored, price: "10.00", purchasePriceGhs: "5.25" });
  assert.deepEqual(diff.changes, {});
  assert.deepEqual(diff.costFieldsChanged, ["purchasePriceGhs"]);
  assert.equal(JSON.stringify(diff).includes("525"), false);
  assert.match(summarizeProductAudit("PRODUCT_UPDATED", stored, diff), /cost prices/);
});

test("RB-11: supplier links, unit and ownership changes are recorded", () => {
  const diff = describeProductChanges(
    stored,
    { ...stored, price: "10.00", purchasePriceGhs: "4.00", unit: "pack", ownership: "outsourced" },
    { vendorIds: { from: [3], to: [5, 3] } }
  );
  assert.deepEqual(Object.keys(diff.changes).sort(), ["ownership", "unit", "vendorIds"]);
  assert.deepEqual(diff.changes.vendorIds, { from: [3], to: [3, 5] });
});

test("RB-11: only fields the save returned are compared", () => {
  // The edit-request approval returns name, description and price only.
  const diff = describeProductChanges(stored, { id: 7, name: "Gold balloons", price: "11.00" });
  assert.deepEqual(diff.changes, { price: { from: 1000, to: 1100 } });
});

test("RB-11: the audit entry carries the product, the request id and the changes", async () => {
  const queries = [];
  const client = { query: async (sql, params) => queries.push({ sql, params }) };
  const diff = describeProductChanges(stored, { ...stored, price: "10.00", purchasePriceGhs: "4.00", showOnWebsite: true });
  await writeProductAudit(client, {
    event: { headers: { "x-request-id": "req-123" } },
    user: { id: 4, fullName: "Ama Owner" },
    organizationId: 1,
    action: "PRODUCT_UPDATED",
    product: stored,
    diff,
  });
  assert.equal(queries.length, 1);
  const params = queries[0].params;
  assert.equal(params[0], 1);
  assert.equal(params[1], 4);
  assert.equal(params[2], "PRODUCT_UPDATED");
  assert.equal(params[3], "product");
  assert.equal(params[4], "7");
  assert.equal(params[8], "inventory");
  assert.equal(params[14], "req-123");
  const metadata = typeof params[16] === "string" ? JSON.parse(params[16]) : params[16];
  assert.deepEqual(metadata.changes, { showOnWebsite: { from: false, to: true } });
  assert.equal(metadata.sku, "BAL-001");
});

test("RB-11: every product change in inventory.js writes an audit entry in its transaction", () => {
  const source = readFileSync(new URL("../inventory.js", import.meta.url), "utf8");
  for (const action of ["PRODUCT_CREATED", "PRODUCT_UPDATED", "PRODUCT_ARCHIVED", "PRODUCT_RESTORED", "PRODUCT_DELETED"]) {
    assert.match(source, new RegExp(`action: "${action}"`), action);
  }
  // Each lifecycle change runs through the helper that commits the change and its entry together.
  assert.equal(source.match(/runProductLifecycleChange\(client, \{/g)?.length, 3);
});

test("RB-04: a save without expected values skips the stale check (compatible)", () => {
  assert.deepEqual(parseExpectedValues({ name: "x" }), { expected: null, error: "" });
  assert.deepEqual(parseExpectedValues({ expected: null }), { expected: null, error: "" });
});

test("RB-04: expected values must be an object of known fields", () => {
  assert.ok(parseExpectedValues({ expected: "price" }).error);
  assert.ok(parseExpectedValues({ expected: [1] }).error);
  assert.match(parseExpectedValues({ expected: { stock: 4 } }).error, /unknown fields: stock/);
});

test("RB-04/RB-08: cost fields count only for users who can see costs", () => {
  const expected = { price: 10, purchasePriceGhs: 9.99 };
  assert.deepEqual(parseExpectedValues({ expected }).expected, { price: 10 });
  assert.deepEqual(parseExpectedValues({ expected }, { includeCost: true }).expected, expected);
});

test("RB-04: matching values are not stale, whatever their format", () => {
  const result = findStaleFields(
    stored,
    { name: " Gold balloons ", price: "10.00", description: "", showOnWebsite: false, vendorIds: [3] },
    { vendorIds: [3] }
  );
  assert.deepEqual(result, { fields: [], current: {} });
});

test("RB-04: changed fields are reported with their stored values in API units", () => {
  const result = findStaleFields(
    stored,
    { price: 9, showOnWebsite: true, unit: "each", vendorIds: [] },
    { vendorIds: [3] }
  );
  assert.deepEqual(result.fields, ["price", "showOnWebsite", "vendorIds"]);
  assert.deepEqual(result.current, { price: 10, showOnWebsite: false, vendorIds: [3] });
});

test("RB-04: inventory.js refuses a stale save with 409 STALE_EDIT before any write", () => {
  const source = readFileSync(new URL("../inventory.js", import.meta.url), "utf8");
  const check = source.indexOf('code: "STALE_EDIT"');
  assert.ok(check > 0);
  assert.ok(check < source.indexOf('status: "pending_approval"'), "before the staff edit request");
  assert.ok(check < source.indexOf("const result = await client.query(insertQuery"), "before the save");
  assert.match(source, /parseExpectedValues\(payload, \{ includeCost: canViewCostPrices\(authUser\) \}\)/);
});

test("RB-04: whole-number fields compare by value, as editors hold them as text", () => {
  const row = { ...stored, sourceCategoryId: 19, attendantsNeeded: 1 };
  const same = findStaleFields(row, { sourceCategoryId: "19", reorderLevel: "2", attendantsNeeded: "1" });
  assert.deepEqual(same.fields, []);
  const changed = findStaleFields(row, { sourceCategoryId: "20", reorderLevel: "3" });
  assert.deepEqual(changed.fields, ["sourceCategoryId", "reorderLevel"]);
  assert.deepEqual(changed.current, { sourceCategoryId: 19, reorderLevel: 2 });
});
