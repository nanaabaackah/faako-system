import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";

const { REEBS_HANDLER_MODULES, evaluateReebsModuleGate } = await import("./moduleGate.js");
const { REEBS_V1_HANDLER_ALIASES } = await import("./versionedRoutes.js");
const { createReebsApiServer } = await import("./server.js");

const functionsDir = new URL("./functions/", import.meta.url);

const listHandlerNames = async () => {
  const names = [];
  for (const entry of await readdir(functionsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".js") || entry.name.endsWith(".test.js")) continue;
    const source = await readFile(new URL(entry.name, functionsDir), "utf8");
    if (/export\s+(async\s+function|const|function)\s+handler\b|export\s*\{[^}]*\bhandler\b[^}]*\}/.test(source)) {
      names.push(entry.name.replace(/\.js$/, ""));
    }
  }
  return names.sort();
};

test("RB-10: every API handler is assigned to a module, and no stale names remain", async () => {
  const handlers = await listHandlerNames();
  assert.deepEqual(
    handlers.filter((name) => !(name in REEBS_HANDLER_MODULES)),
    [],
    "classify new handlers in backend/moduleGate.js"
  );
  assert.deepEqual(Object.keys(REEBS_HANDLER_MODULES).filter((name) => !handlers.includes(name)), []);
});

test("RB-10: an unclassified handler is refused rather than exposed", () => {
  assert.deepEqual(evaluateReebsModuleGate("brandNewHandler", { method: "GET" }), {
    allowed: false,
    module: "unclassified",
  });
});

test("RB-10: Dashboard, Stock, Settings and Users stay reachable", () => {
  for (const name of [
    "dashboardOverview", "inventory", "inventoryVariants", "stock", "stockActivity",
    "sourceCategories", "specificCategories", "maintenance", "bookingAvailability",
    "portal-settings", "commercial-config", "staffProfile", "users",
  ]) {
    for (const method of ["GET", "POST"]) {
      assert.equal(evaluateReebsModuleGate(name, { method, hasCredentials: true }).allowed, true, `${method} ${name}`);
    }
  }
});

test("RB-10: sign-in, the public website, Water and webhooks are never gated", () => {
  for (const name of [
    "login", "logout", "authSession", "accountAccess", "forgotPassword", "resetPassword",
    "bouncy_castles", "indoor_games", "machines", "bookingRules", "contact", "publicCommercialConfig",
    "inventoryCounts", "water", "water-momo-webhook", "paystack-webhook", "railwayEvents",
  ]) {
    assert.equal(evaluateReebsModuleGate(name, { method: "POST", hasCredentials: false }).allowed, true, name);
    assert.equal(evaluateReebsModuleGate(name, { method: "POST", hasCredentials: true }).allowed, true, name);
  }
});

test("RB-10: staff requests to inactive modules are refused", () => {
  for (const [name, module] of [
    ["orders", "orders"], ["payments", "payments"], ["invoice-documents", "invoicing"],
    ["accounting-journals", "accounting"], ["expenses", "expenses"], ["hr", "people"],
    ["deliveries", "delivery"], ["reports", "reports"], ["marketing", "marketing"],
    ["documents", "documents"], ["userStats", "pos"], ["publicStats", "reports"],
  ]) {
    assert.deepEqual(evaluateReebsModuleGate(name, { method: "GET", hasCredentials: true }), { allowed: false, module }, name);
  }
});

test("RB-10: browser preflight requests are never refused by the gate", () => {
  assert.equal(evaluateReebsModuleGate("orders", { method: "OPTIONS" }).allowed, true);
});

// v1.1.0 switches Customers and Suppliers on (SH-01). The read-only exceptions for
// vendors and Water customers stay in the gate: they apply again if either module
// is switched off as a rollback.
test("v1.1: Suppliers is on, so supplier reads and writes reach the handler", () => {
  for (const method of ["GET", "POST", "PUT", "PATCH"]) {
    assert.equal(evaluateReebsModuleGate("vendors", { method, hasCredentials: true }).allowed, true, method);
  }
});

test("v1.1: Customers is on, so the CRM and contact requests reach their handlers", () => {
  for (const method of ["GET", "POST", "PUT", "PATCH"]) {
    assert.equal(evaluateReebsModuleGate("customers", { method, hasCredentials: true, query: {} }).allowed, true, method);
    assert.equal(
      evaluateReebsModuleGate("customers", { method, hasCredentials: true, query: { scope: "water" } }).allowed,
      true,
      `Water ${method}`
    );
  }
  assert.equal(evaluateReebsModuleGate("contactRequests", { method: "GET", hasCredentials: true }).allowed, true);
  assert.equal(evaluateReebsModuleGate("contactRequests", { method: "PATCH", hasCredentials: true }).allowed, true);
});

test("RB-10: anonymous website commerce requests keep the handler's paused-commerce response", () => {
  for (const name of ["bookings", "createOrder", "checkoutQuote"]) {
    assert.equal(evaluateReebsModuleGate(name, { method: "POST", hasCredentials: false }).allowed, true, name);
    assert.equal(evaluateReebsModuleGate(name, { method: "GET", hasCredentials: true }).allowed, false, name);
  }
});

test("RB-10: every versioned alias resolves to a classified handler", () => {
  for (const [route, name] of Object.entries(REEBS_V1_HANDLER_ALIASES)) {
    assert.ok(name in REEBS_HANDLER_MODULES, `${route} -> ${name}`);
  }
});

const listen = (app) => new Promise((resolve, reject) => {
  const server = app.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  server.once("error", reject);
});

test("RB-10: the API refuses inactive modules before any handler or database work", async (context) => {
  const { server, port } = await listen(createReebsApiServer());
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const headers = { Origin: "http://localhost:5174", Authorization: "Bearer test-session", "X-Request-Id": "req_rb10_gate_test" };

  for (const route of ["/api/orders", "/api/v1/bookings", "/api/payments", "/api/accounting-journals"]) {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, { headers });
    assert.equal(response.status, 403, route);
    const body = await response.json();
    assert.equal(body.code, "MODULE_INACTIVE", route);
    assert.equal(body.ok, false, route);
    assert.equal(body.apiError.code, "permission_error", route);
    assert.equal(response.headers.get("x-request-id"), "req_rb10_gate_test", route);
    assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:5174", route);
  }

  const preflight = await fetch(`http://127.0.0.1:${port}/api/orders`, {
    method: "OPTIONS",
    headers: { Origin: "http://localhost:5174", "Access-Control-Request-Method": "GET" },
  });
  assert.notEqual(preflight.status, 403);
});

test("decision #4: the manager app is off while Orders and Bookings are", () => {
  for (const name of ["managerLogin", "managerOrders", "managerTokens", "managerBookings"]) {
    const result = evaluateReebsModuleGate(name, { method: "POST", hasCredentials: false });
    assert.equal(result.allowed, false, name);
  }
});
