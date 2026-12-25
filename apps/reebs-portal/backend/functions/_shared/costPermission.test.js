import assert from "node:assert/strict";
import test from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const {
  INVENTORY_COST_FIELDS,
  USER_GRANTABLE_PERMISSIONS,
  canViewCostPrices,
  hasPermission,
  redactCostFields,
} = await import("./accessControl.js");
const { cleanPermissions } = await import("../users.js");

test("RB-08: owners and admins see cost prices by role; other roles do not", () => {
  for (const role of ["Owner", "Admin"]) assert.equal(canViewCostPrices({ role }), true, role);
  // Manager, Warehouse and Driver labels are removed roles that read as Staff (25 Dec 2026).
  for (const role of ["Staff", "Sales", "Manager", "Warehouse", "Driver", "Water", ""]) {
    assert.equal(canViewCostPrices({ role }), false, role || "no role");
  }
});

test("RB-07: the one per-user switch grants cost prices, stored as an object or a JSON string", () => {
  assert.equal(canViewCostPrices({ role: "Staff", permissions: { "inventory:cost_view": true } }), true);
  assert.equal(canViewCostPrices({ role: "Warehouse", permissions: '{"inventory:cost_view":true}' }), true);
  assert.equal(canViewCostPrices({ role: "Staff", permissions: { "inventory:cost_view": false } }), false);
  assert.equal(canViewCostPrices({ role: "Staff", permissions: { "inventory:cost_view": "yes" } }), false);
  assert.equal(canViewCostPrices({ role: "Staff", permissions: "not json" }), false);
});

test("RB-07: other stored per-user keys still grant nothing, so no access is widened", () => {
  const user = { role: "Staff", permissions: { "users:write": true, "settings:write": true, "*": true } };
  assert.equal(hasPermission(user, "users:write"), false);
  assert.equal(hasPermission(user, "settings:write"), false);
  assert.equal(hasPermission(user, "inventory:approve"), false);
  assert.deepEqual(USER_GRANTABLE_PERMISSIONS, ["inventory:cost_view"]);
});

test("RB-08: cost fields are removed only for someone without the permission", () => {
  const item = { id: 1, price: 45, stockValue: 450, purchasePriceGhs: 25, purchasePriceGbp: 1.2, purchasePriceCad: null, saleValue: 900 };
  const redacted = redactCostFields(item, false);
  for (const field of INVENTORY_COST_FIELDS) assert.equal(field in redacted, false, field);
  assert.equal(redacted.price, 45);
  assert.equal(redacted.stockValue, 450, "retail stock value is not a cost");
  assert.equal(item.purchasePriceGhs, 25, "the original row is not changed");
  assert.equal(redactCostFields(item, true), item);
});

test("RB-07: user saves accept only the cost switch and ignore every other key", () => {
  assert.deepEqual(cleanPermissions({ "inventory:cost_view": true, "orders:write": true }), { "inventory:cost_view": true });
  assert.deepEqual(cleanPermissions('{"inventory:cost_view":false}'), { "inventory:cost_view": false });
  assert.deepEqual(cleanPermissions({ "inventory:cost_view": "true" }), { "inventory:cost_view": false });
  assert.equal(cleanPermissions({ "orders:write": true }), null, "nothing to change");
  assert.equal(cleanPermissions(["inventory:cost_view"]), null);
  assert.equal(cleanPermissions(null), null);
});
