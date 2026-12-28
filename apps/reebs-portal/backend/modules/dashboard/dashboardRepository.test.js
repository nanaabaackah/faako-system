import test from "node:test";
import assert from "node:assert/strict";
import {
  CORE_PRODUCT_FILTER,
  buildCoreBookingFilter,
  buildCoreOrderFilter,
  fetchDashboardOverview,
} from "./dashboardRepository.js";

test("core product scope explicitly excludes Water category and configuration", () => {
  assert.match(CORE_PRODUCT_FILTER, /sourceCategoryCode/);
  assert.match(CORE_PRODUCT_FILTER, /<> 'WATER'/);
  assert.match(CORE_PRODUCT_FILTER, /waterProductConfig/);
});

test("activity uses the selected period and failed widgets cannot masquerade as zero or all-clear", async () => {
  const window = { start: new Date("2026-09-01T00:00:00Z"), end: new Date("2026-09-02T00:00:00Z") };
  const failures = [];
  const calls = [];
  const client = { query: async (sql, params) => {
    calls.push(sql);
    if (sql.includes("information_schema")) return { rows: [] };
    if (sql.includes("AS open_orders")) throw new Error("Private SQL diagnostic");
    if (sql.includes("FROM \"orderEvent\"")) {
      assert.deepEqual(params, [7, window.start.toISOString(), window.end.toISOString()]);
      assert.match(sql, /oe\."createdAt" >= \$2 AND oe\."createdAt" < \$3/);
      assert.match(sql, /LIMIT 8/);
    }
    return { rows: [] };
  } };
  const result = await fetchDashboardOverview({ client, organizationId: 7, window,
    permissions: { canReadOrders: true }, onWidgetError: (widget) => failures.push(widget) });
  assert.deepEqual(result.unavailable, ["orders"]);
  assert.deepEqual(failures, ["orders"]);
  assert.equal(result.summary.orders, null);
  assert.equal(result.summary.payments, null);
  assert.equal(calls.some((sql) => sql.includes('FROM "paymentRecord"')), false);
  assert.doesNotMatch(JSON.stringify(result), /Private SQL/);
});

test("core order scope uses business unit when deployed and still excludes Water items", () => {
  const columns = { order: new Set(["businessUnit"]) };
  const filter = buildCoreOrderFilter(columns, "orders_alias");
  assert.match(filter, /REEBS_CORE/);
  assert.match(filter, /waterProductConfig/);
  assert.match(filter, /orders_alias/);
});

test("operational-only dashboard responses exclude financial values at the server boundary", async () => {
  const client = { query: async (sql) => ({ rows: sql.includes("AS open_orders")
    ? [{ open_orders: 2, outstanding_cents: 99000, reconciliation_count: 3 }] : [] }) };
  const window = { start: new Date("2026-09-01T00:00:00Z"), end: new Date("2026-09-02T00:00:00Z") };
  const result = await fetchDashboardOverview({ client, organizationId: 7, window,
    permissions: { canReadOrders: true, canReadFinancials: false } });
  assert.equal(result.summary.orders.open, 2);
  assert.equal(Object.hasOwn(result.summary.orders, "outstandingCents"), false);
  assert.equal(Object.hasOwn(result.summary.orders, "reconciliationCount"), false);
  assert.equal(result.summary.payments, null);
  const authorized = await fetchDashboardOverview({ client, organizationId: 7, window,
    permissions: { canReadOrders: true, canReadFinancials: true } });
  assert.equal(authorized.summary.orders.outstandingCents, 99000);
});

test("core booking scope excludes bookings containing Water-configured products", () => {
  const filter = buildCoreBookingFilter("booking_alias");
  assert.match(filter, /bookingItem/);
  assert.match(filter, /waterProductConfig/);
  assert.match(filter, /booking_alias/);
});

test("R5: dashboard cost threshold is the Stock page's", async () => {
  const { COST_COVERAGE_THRESHOLD } = await import("./dashboardRepository.js");
  const stockPage = await import("../../../src/domains/inventory/stockValuation.js");
  assert.equal(COST_COVERAGE_THRESHOLD, stockPage.COST_COVERAGE_THRESHOLD);
});

test("R5: retail valuation sends nothing about cost without the cost permission", async () => {
  const { buildRetailValuation } = await import("./dashboardRepository.js");
  const row = { retail_in_stock: 10, retail_costed: 9, retail_selling_cents: 50000, retail_cost_cents: 30000 };
  assert.deepEqual(buildRetailValuation(row, false), { basis: "selling", valueCents: 50000, inStockItems: 10 });
  const reliable = buildRetailValuation(row, true);
  assert.equal(reliable.basis, "cost");
  assert.equal(reliable.valueCents, 30000);
  assert.equal(reliable.costedItems, 9);
  const thin = buildRetailValuation({ ...row, retail_costed: 7 }, true);
  assert.equal(thin.basis, "selling");
  assert.equal(thin.valueCents, 50000);
  assert.equal(thin.costIsReliable, false);
  assert.equal(buildRetailValuation({ retail_in_stock: 0 }, true).costIsReliable, false);
});

test("R5: stock summary uses the Stock list's scope and segments, and reads no customer data", async () => {
  const { fetchStockSummary, STOCK_LIST_FILTER } = await import("./dashboardRepository.js");
  const calls = [];
  const client = { query: async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes("WITH core")) {
      return { rows: [{ items: 12, retail_items: 7, retail_units: 40, rental_items: 4, rental_capacity: 30,
        outsourced_items: 1, low_stock: 2, out_of_stock: 3, on_website: 5, hidden_from_website: 7,
        missing_price: 1, retail_selling_cents: 1000, retail_in_stock: 5, retail_costed: 1, retail_cost_cents: 300 }] };
    }
    return { rows: [{ past_open_bookings: 2, held_today: 34 }] };
  } };
  const summary = await fetchStockSummary({ client, organizationId: 7, today: "2026-12-25" });
  assert.deepEqual(calls[0].params, [7]);
  assert.deepEqual(calls[1].params, [7, "2026-12-25"]);
  for (const { sql } of calls) {
    assert.ok(sql.includes(STOCK_LIST_FILTER));
    assert.match(sql, /ownership/);
    assert.doesNotMatch(sql, /customer|venue|totalAmount|notes/i);
  }
  assert.match(STOCK_LIST_FILTER, /isArchived/);
  assert.match(STOCK_LIST_FILTER, /waterProductConfig/);
  assert.doesNotMatch(STOCK_LIST_FILTER, /p\."isActive"/, "inactive items stay, as on the Stock list");
  assert.equal(summary.rental.availableToday, 0, "never below zero");
  assert.equal(summary.bookingsPastEnd, 2);
  assert.deepEqual(summary.valuation, { basis: "selling", valueCents: 1000, inStockItems: 5 });
});

test("R5: every stock attention item opens the Stock view that matches its count", async () => {
  const client = { query: async (sql) => {
    if (sql.includes("WITH core")) return { rows: [{ items: 3, low_stock: 1, out_of_stock: 2, missing_price: 1 }] };
    if (sql.includes("past_open_bookings")) return { rows: [{ past_open_bookings: 1, held_today: 0 }] };
    return { rows: [] };
  } };
  const window = { start: new Date("2026-12-01T00:00:00Z"), end: new Date("2026-12-25T00:00:00Z") };
  const result = await fetchDashboardOverview({ client, organizationId: 7, window,
    permissions: { canReadInventory: true, canConfigureInventory: true } });
  const links = Object.fromEntries(result.attention.map((item) => [item.id, [item.count, item.action.href]]));
  assert.deepEqual(links["out-of-stock"], [2, "/admin/inventory?stock=out"]);
  assert.deepEqual(links["low-stock"], [1, "/admin/inventory?stock=low"]);
  assert.deepEqual(links["bookings-past-end"], [1, "/admin/inventory?scope=rental"]);
  assert.equal(result.summary.inventory.unavailable, 2);
  assert.equal(result.summary.orders, null);
});

test("Dashboard stock movements say added or removed, not stockin or stockout (UI-05)", async () => {
  const { fetchDashboardOverview } = await import("./dashboardRepository.js");
  const window = { start: new Date("2026-12-01T00:00:00Z"), end: new Date("2026-12-29T00:00:00Z") };
  const client = { query: async (sql) => {
    if (sql.includes('FROM "stockMovement" sm') && sql.includes("LIMIT 8")) {
      assert.doesNotMatch(sql, /' stock ', LOWER/);
      return { rows: [
        { id: "stock-1", productName: "5pk Black School Socks", type: "StockOut", quantity: 2, reasonCode: "REMOVE", reference: "SKU-1", createdAt: "2026-12-20T10:00:00Z" },
        { id: "stock-2", productName: "Balloons", type: "StockIn", quantity: 5, reasonCode: "RECEIVE", reference: null, createdAt: "2026-12-21T10:00:00Z" },
      ] };
    }
    return { rows: [] };
  } };
  const result = await fetchDashboardOverview({ client, organizationId: 7, window, permissions: { canReadInventory: true } });
  const stockRows = result.activity.filter((row) => row.kind === "inventory");
  assert.deepEqual(stockRows.map((row) => [row.summary, row.status]).sort(), [
    ["5pk Black School Socks: 2 removed", "removed"],
    ["Balloons: 5 added", "added"],
  ]);
  assert.doesNotMatch(JSON.stringify(stockRows), /stockin|stockout/i);
});
