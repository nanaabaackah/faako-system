import assert from "node:assert/strict";
import test from "node:test";
import { mergeWaterDashboards } from "./consolidated.js";

const pack = {
  businessUnit: "WATER", permissions: { canViewFinance: true }, products: [{ key: "gwater-15pk" }, { key: "sachet-water-30pk" }],
  product: { key: "gwater-15pk" },
  summary: { revenue: 30000, cashCollected: 20000, outstandingBalance: 10000, grossProfit: 10000, stockOnHand: 8, unitsSold: 2, profitabilityAvailable: true },
  sales: [
    { id: 71, orderId: 70, productKey: "gwater-15pk", totalAmount: 6000, date: "2026-09-24" },
    { id: 5, orderId: 5, productKey: "gwater-15pk", totalAmount: 24000, date: "2026-09-01" },
  ],
  collections: [{ id: 1, saleId: 5, amountCents: 20000, paidAt: "2026-09-02" }],
  expenses: [],
};
const sachet = {
  ...pack,
  product: { key: "sachet-water-30pk" },
  summary: { revenue: 1200, cashCollected: 0, outstandingBalance: 1200, grossProfit: null, stockOnHand: 4, unitsSold: 1, profitabilityAvailable: false },
  sales: [{ id: 72, orderId: 70, productKey: "sachet-water-30pk", totalAmount: 1200, date: "2026-09-24" }],
  collections: [],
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

test("a staff merge contains only fields the per-product staff responses had", () => {
  const staff = (dashboard) => ({ ...dashboard, summary: { stockOnHand: dashboard.summary.stockOnHand, unitsSold: dashboard.summary.unitsSold } });
  const merged = mergeWaterDashboards([staff(pack), staff(sachet)]);
  assert.deepEqual(Object.keys(merged.summary), ["orderCount"]);
  assert.equal(merged.productSummaries["gwater-15pk"].unitsSold, 2);
});
