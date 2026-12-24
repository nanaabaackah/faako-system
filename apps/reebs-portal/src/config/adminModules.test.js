import assert from "node:assert/strict";
import test from "node:test";
import { filterVisibleModules, getModuleByKey, isModuleEnabled, isModuleVisible } from "@faako/config";
import { REEBS_ADMIN_MODULES } from "./adminModules.js";

const visibleSidebarKeys = () =>
  filterVisibleModules(REEBS_ADMIN_MODULES).flatMap((module) => [
    ...(module.sidebar === false ? [] : [module.key]),
    ...(module.children || [])
      .filter((child) => child.sidebar !== false && isModuleVisible(child))
      .map((child) => child.key),
  ]);

test("RB-10: the v1.0.0 sidebar lists only Dashboard, Stock, Maintenance, Users & Permissions, Settings and the external links", () => {
  assert.deepEqual(visibleSidebarKeys().sort(), ["home", "inventory", "maintenance", "roles", "settings", "water", "website"]);
});

test("RB-10: switched-off modules stay in the registry, hidden and disabled", () => {
  for (const key of ["orders", "bookings", "pos", "payments", "customers", "vendors", "reports", "audit-log", "hr", "marketing"]) {
    const module = getModuleByKey(REEBS_ADMIN_MODULES, key);
    assert.ok(module, key);
    assert.equal(isModuleVisible(module), false, key);
    assert.equal(isModuleEnabled(module), false, key);
  }
});

test("RB-10: every registry entry names the module that owns it", () => {
  const missing = [];
  const walk = (entries) => entries.forEach((entry) => {
    if (!entry.reebsModule) missing.push(entry.key);
    walk(entry.children || []);
  });
  walk(REEBS_ADMIN_MODULES);
  assert.deepEqual(missing, []);
});

test("navigation uses the v1.0.0 labels", () => {
  assert.equal(getModuleByKey(REEBS_ADMIN_MODULES, "home").label, "Dashboard");
  assert.equal(getModuleByKey(REEBS_ADMIN_MODULES, "inventory").label, "Stock");
  assert.equal(getModuleByKey(REEBS_ADMIN_MODULES, "roles").label, "Users & Permissions");
});
