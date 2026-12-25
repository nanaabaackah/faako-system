import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DEFAULT_STOCK_UNITS,
  STOCK_UNIT_PATTERN,
  readStockDefaults,
  sanitizeStockDefaults,
} from "./stockUnits.js";
import { buildStockDefaultsAuditEvent, readPortalSettings } from "../portal-settings.js";

test("RB-17: stock defaults are validated strictly when saved", () => {
  assert.deepEqual(sanitizeStockDefaults({ lowStockLevel: 5, units: ["Pack ", "each", "pack", "carton"] }, { strict: true }).value,
    { lowStockLevel: 5, units: ["pack", "each", "carton"] });
  assert.deepEqual(sanitizeStockDefaults({ lowStockLevel: 0, units: ["box"] }, { strict: true }).value.units, ["each", "box"],
    "each is always kept");
  assert.match(sanitizeStockDefaults({ lowStockLevel: -1, units: [] }, { strict: true }).error, /whole number/);
  assert.match(sanitizeStockDefaults({ lowStockLevel: 2.5, units: [] }, { strict: true }).error, /whole number/);
  assert.match(sanitizeStockDefaults({ lowStockLevel: 2, units: ["2 litres"] }, { strict: true }).error, /not a unit/);
  assert.match(sanitizeStockDefaults({ lowStockLevel: 2, units: "each" }, { strict: true }).error, /list/);
  const many = Array.from({ length: 31 }, (_, i) => `unit${i}`);
  assert.match(sanitizeStockDefaults({ lowStockLevel: 2, units: many }, { strict: true }).error, /30 units/);
});

test("RB-17: a damaged stored value falls back to the defaults", async () => {
  assert.deepEqual(sanitizeStockDefaults("nonsense").value, { lowStockLevel: 2, units: [...DEFAULT_STOCK_UNITS] });
  const client = { query: async (sql, params) => {
    assert.deepEqual(params, [7, "portal.stockDefaults"]);
    return { rows: [{ value: "{not json" }] };
  } };
  assert.equal((await readStockDefaults(client, 7)).lowStockLevel, 2);
});

test("RB-17: settings return the defaults and fixed regional values, and only owners and admins may change them", async () => {
  const client = { query: async () => ({ rows: [{ key: "portal.stockDefaults", value: JSON.stringify({ lowStockLevel: 4, units: ["each", "crate"] }) }] }) };
  const owner = await readPortalSettings(client, { organizationId: 1, user: { id: 1, role: "Owner" } });
  assert.deepEqual(owner.stockDefaults, { lowStockLevel: 4, units: ["each", "crate"] });
  assert.equal(owner.regional.currency, "GHS");
  assert.equal(owner.regional.timezone, "Africa/Accra");
  assert.equal(owner.capabilities.canManageStockDefaults, true);
  const staff = await readPortalSettings(client, { organizationId: 1, user: { id: 3, role: "Staff" } });
  assert.equal(staff.capabilities.canManageStockDefaults, false);
  const audit = buildStockDefaultsAuditEvent({ event: {}, organizationId: 1, authUser: { id: 1 }, previous: null, next: { lowStockLevel: 3, units: ["each"] } });
  assert.equal(audit.action, "PORTAL_STOCK_DEFAULTS_UPDATED");
  assert.equal(audit.metadata.previous.lowStockLevel, 2);
});

test("RB-17: the Stock API uses the saved level for new items, and the pages share the unit rule", () => {
  const inventory = readFileSync(new URL("../inventory.js", import.meta.url), "utf8");
  assert.match(inventory, /: \(await readStockDefaults\(client, organizationId\)\)\.lowStockLevel;/);
  assert.match(inventory, /import \{ STOCK_UNIT_PATTERN, readStockDefaults \} from "\.\/_shared\/stockUnits\.js";/);
  for (const page of ["../../../src/pages/Admin/Admin.jsx", "../../../src/pages/AdminSettings/AdminSettings.jsx"]) {
    const source = readFileSync(new URL(page, import.meta.url), "utf8");
    assert.ok(source.includes(`const STOCK_UNIT_PATTERN = ${STOCK_UNIT_PATTERN};`), page);
  }
  const settings = readFileSync(new URL("../../../src/pages/AdminSettings/AdminSettings.jsx", import.meta.url), "utf8");
  assert.ok(settings.includes(`const DEFAULT_STOCK_UNITS = ${JSON.stringify(DEFAULT_STOCK_UNITS).replaceAll(",", ", ")};`));
});
