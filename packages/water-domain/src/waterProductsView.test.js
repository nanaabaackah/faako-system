import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWaterProductsSummary, isWithinWaterRange, mergeWaterDashboards, resolveWaterCalendarRange,
} from "./waterProductsView.js";
import { groupWaterOrderLines } from "./waterOrders.js";

const pack = {
  businessUnit: "WATER", permissions: { canViewFinance: true }, products: [{ key: "gwater-15pk" }, { key: "sachet-water-30pk" }],
  summary: { revenue: 30000, cashCollected: 20000, outstandingBalance: 10000, grossProfit: 10000, stockOnHand: 8, unitsSold: 2, profitabilityAvailable: true },
  sales: [
    { id: 71, orderId: 70, productKey: "gwater-15pk", totalAmount: 6000, date: "2026-09-24" },
    { id: 5, orderId: 5, productKey: "gwater-15pk", totalAmount: 24000, date: "2026-09-01" },
  ],
  collections: [{ id: 1, saleId: 5, amountCents: 20000, paidAt: "2026-09-02" }],
  expenses: [{ id: 3, amount: 500, date: "2026-09-03" }],
  product: { key: "gwater-15pk", purchaseCost: 1100 },
};
const sachet = {
  ...pack,
  product: { key: "sachet-water-30pk", purchaseCost: 400 },
  summary: { revenue: 1200, cashCollected: 0, outstandingBalance: 1200, grossProfit: null, stockOnHand: 4, unitsSold: 1, profitabilityAvailable: false },
  sales: [{ id: 72, orderId: 70, productKey: "sachet-water-30pk", totalAmount: 1200, date: "2026-09-24" }],
  collections: [],
  expenses: [],
};

test("money totals add across products, stock stays per product, and a mixed order counts once", () => {
  const merged = mergeWaterDashboards([pack, sachet]);
  assert.equal(merged.view, "all-products");
  assert.equal(merged.summary.revenue, 31200);
  assert.equal(merged.summary.cashCollected, 20000);
  assert.equal(merged.summary.outstandingBalance, 11200);
  assert.equal(merged.summary.orderCount, 2);
  assert.equal(Object.hasOwn(merged.summary, "stockOnHand"), false);
  assert.equal(merged.productSummaries["sachet-water-30pk"].stockOnHand, 4);
  assert.equal(merged.productSummaries["gwater-15pk"].stockOnHand, 8);
});

test("a total one product cannot state is not stated for all products", () => {
  const merged = mergeWaterDashboards([pack, sachet]);
  assert.equal(merged.summary.grossProfit, null);
  assert.equal(merged.summary.profitabilityAvailable, false);
});

test("lines from every product are listed newest first with their order ids", () => {
  const merged = mergeWaterDashboards([pack, sachet]);
  assert.deepEqual(merged.sales.map((sale) => [sale.id, sale.orderId]), [[72, 70], [71, 70], [5, 5]]);
});

test("rows without a product field are tagged with the product they came from", () => {
  const merged = mergeWaterDashboards([pack, sachet]);
  assert.equal(merged.expenses[0].productKey, "gwater-15pk");
  assert.deepEqual(merged.productCosts, { "gwater-15pk": 1100, "sachet-water-30pk": 400 });
});

test("a staff merge contains only fields the per-product staff responses had", () => {
  const staff = (dashboard) => ({
    ...dashboard, product: { key: dashboard.product.key }, expenses: [],
    summary: { stockOnHand: dashboard.summary.stockOnHand, unitsSold: dashboard.summary.unitsSold },
  });
  const merged = mergeWaterDashboards([staff(pack), staff(sachet)]);
  assert.deepEqual(Object.keys(merged.summary), ["orderCount"]);
  assert.equal(Object.hasOwn(merged, "productCosts"), false);
  assert.deepEqual(merged.expenses, []);
  assert.equal(merged.productSummaries["gwater-15pk"].unitsSold, 2);
});

test("lines group into orders: a mixed order is one order and a legacy line is its own order", () => {
  const orders = groupWaterOrderLines([
    { id: 72, orderId: 70, productKey: "sachet-water-30pk", totalAmount: 1200, amountPaidCents: 0, balanceDueCents: 1200, customerName: "Ama" },
    { id: 5, productKey: "gwater-15pk", totalAmount: 24000, amountPaidCents: 24000, balanceDueCents: 0 },
    { id: 71, orderId: 70, productKey: "gwater-15pk", totalAmount: 6000, amountPaidCents: 6000, balanceDueCents: 0, customerName: "Ama" },
  ]);
  assert.deepEqual(orders.map((order) => [order.orderId, order.lines.map((line) => line.id)]), [[70, [71, 72]], [5, [5]]]);
  assert.equal(orders[0].totalAmount, 7200);
  assert.equal(orders[0].amountPaidCents, 6000);
  assert.equal(orders[0].balanceDueCents, 1200);
  assert.equal(orders[0].customerName, "Ama");
});

test("calendar ranges use local days and count a date-only value as that day", () => {
  const now = new Date(2026, 11, 23, 15, 0);
  const today = resolveWaterCalendarRange("today", now);
  assert.equal(isWithinWaterRange("2026-12-23", today), true);
  assert.equal(isWithinWaterRange("2026-12-22", today), false);
  const week = resolveWaterCalendarRange("week", now);
  assert.equal(isWithinWaterRange("2026-12-17", week), true);
  assert.equal(isWithinWaterRange("2026-12-16", week), false);
  const month = resolveWaterCalendarRange("month", now);
  assert.equal(isWithinWaterRange("2026-12-01", month), true);
  assert.equal(isWithinWaterRange("2026-11-30", month), false);
  assert.equal(resolveWaterCalendarRange("all", now), null);
  assert.equal(isWithinWaterRange("2020-01-01", null), true);
});

test("each product keeps its own stock and cost basis; money adds for the period", () => {
  const rows = {
    restocks: [
      { productKey: "gwater-15pk", quantity: 10, unitCost: 1100, date: "2026-12-01" },
      { productKey: "sachet-water-30pk", quantity: 20, unitCost: 400, date: "2026-11-01" },
    ],
    sales: [
      { productKey: "gwater-15pk", quantity: 2, totalAmount: 3000, unitCostAtSaleCents: 1100, date: "2026-12-20", paymentMethod: "cash", collectedCents: 3000, applicationCount: 1 },
      { productKey: "sachet-water-30pk", quantity: 5, totalAmount: 3000, unitCostAtSaleCents: 400, date: "2026-11-15", paymentMethod: "credit", collectedCents: 0, applicationCount: 0 },
    ],
  };
  const summary = buildWaterProductsSummary({
    ...rows, productKeys: ["gwater-15pk", "sachet-water-30pk"],
    currentCostPrices: { "gwater-15pk": 1100, "sachet-water-30pk": 400 },
    range: resolveWaterCalendarRange("month", new Date(2026, 11, 23)),
  });
  assert.equal(summary.byProduct["gwater-15pk"].live.stockOnHand, 8);
  assert.equal(summary.byProduct["sachet-water-30pk"].live.stockOnHand, 15);
  assert.equal(Object.hasOwn(summary.live, "stockOnHand"), false);
  assert.equal(summary.tracked.revenue, 3000);
  assert.equal(summary.tracked.grossProfit, 3000 - 2200);
  assert.equal(summary.live.revenue, 6000);
  assert.equal(summary.live.outstandingBalance, 3000);
  assert.equal(summary.tracked.outstandingBalance, 3000);
});
