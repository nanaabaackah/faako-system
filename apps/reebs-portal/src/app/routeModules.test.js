import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { REEBS_MODULE_KEYS } from "@faako/config";
import { PLATFORM_ROUTE, getInactiveRouteRedirect, isReebsRouteActive } from "./routeModules.js";

const routeSource = readFileSync(new URL("./routeConfig.js", import.meta.url), "utf8");
const moduleValues = { ...Object.fromEntries(Object.entries(REEBS_MODULE_KEYS).map(([key, value]) => [`K.${key}`, value])), PLATFORM_ROUTE };

const adminRoutes = [...routeSource.matchAll(/^\s*\{ path: "(\/admin[^"]*)"(.*)\},$/gm)].map(([, path, rest]) => {
  const module = rest.match(/module: ([A-Z_.]+)/)?.[1];
  const inactiveRedirect = rest.match(/inactiveRedirect: "([^"]+)"/)?.[1];
  return { path, module: module ? moduleValues[module] : undefined, inactiveRedirect };
});

test("RB-10: every portal page names the module that owns it", () => {
  assert.ok(adminRoutes.length > 30);
  assert.deepEqual(adminRoutes.filter((route) => !route.module).map((route) => route.path), []);
});

// v1.1.0 adds Customers (/admin/crm) and Suppliers (/admin/suppliers), with their old
// addresses as redirects (SH-01).
test("v1.1: only Dashboard, Stock, Customers, Suppliers, Settings, Users & Permissions and the Water link render", () => {
  const active = adminRoutes.filter(isReebsRouteActive).map((route) => route.path).sort();
  assert.deepEqual(active, [
    "/admin",
    "/admin/advanced",
    "/admin/crm",
    "/admin/customers",
    "/admin/inventory",
    "/admin/inventory/products",
    "/admin/inventory/templates",
    "/admin/maintenance",
    "/admin/profile",
    "/admin/roles",
    "/admin/settings",
    "/admin/suppliers",
    "/admin/vendors",
    "/admin/water",
    "/admin/website-template",
  ]);
});

test("RB-10: switched-off pages redirect to the dashboard, and /admin/users to Users & Permissions", () => {
  const byPath = Object.fromEntries(adminRoutes.map((route) => [route.path, route]));
  for (const path of ["/admin/orders", "/admin/bookings", "/admin/payments", "/admin/store-mode", "/admin/reports", "/admin/invoicing"]) {
    assert.equal(isReebsRouteActive(byPath[path]), false, path);
    assert.equal(getInactiveRouteRedirect(byPath[path]), "/admin", path);
  }
  assert.equal(getInactiveRouteRedirect(byPath["/admin/users"]), "/admin/roles");
});

test("routes without a module (sign-in pages) are never redirected by the policy", () => {
  assert.equal(isReebsRouteActive({ path: "/login" }), true);
});
