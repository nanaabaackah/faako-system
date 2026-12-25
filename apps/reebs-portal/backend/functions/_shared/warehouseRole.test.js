import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { hasPermission } from "./accessControl.js";

const warehouse = { role: "Warehouse" };

test("decision #2: Warehouse records stock adjustments and nothing else on Stock", () => {
  assert.equal(hasPermission(warehouse, "inventory:read"), true);
  assert.equal(hasPermission(warehouse, "inventory:adjust"), true);
  for (const denied of ["inventory:write", "inventory:approve", "inventory:cost_view", "users:read", "financials:read"]) {
    assert.equal(hasPermission(warehouse, denied), false, denied);
  }
  assert.equal(hasPermission({ role: "staff" }, "inventory:adjust"), false);
  assert.equal(hasPermission({ role: "manager" }, "inventory:adjust"), true);
  assert.equal(hasPermission({ role: "owner" }, "inventory:adjust"), true);
});

test("decision #2: only the stock ledger takes inventory:adjust", () => {
  const stock = readFileSync(new URL("../stock.js", import.meta.url), "utf8");
  assert.match(stock, /roles: \["owner", "admin", "manager", "warehouse"\]/);
  assert.match(stock, /permission: "inventory:adjust"/);
  const variants = readFileSync(new URL("../inventoryVariants.js", import.meta.url), "utf8");
  assert.match(variants, /\["owner", "admin", "manager"\]/, "variant edits stay manager and above");
});
