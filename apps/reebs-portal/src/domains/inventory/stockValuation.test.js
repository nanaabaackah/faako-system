import test from "node:test";
import assert from "node:assert/strict";
import {
  COST_COVERAGE_THRESHOLD,
  describeCostCoverage,
  getCostValue,
  getSellingValue,
  getUnitCostGhs,
  summarizeStockValuation,
} from "./stockValuation.js";

test("selling value is stock × price and ignores the stored stockValue column", () => {
  assert.equal(getSellingValue({ quantity: 4, price: 12.5, stockValue: 999 }), 50);
  assert.equal(getSellingValue({ quantity: -3, price: 10 }), 0);
  assert.equal(getSellingValue({ quantity: 3, price: null }), 0);
});

test("only a cedi purchase price counts as a cost", () => {
  assert.equal(getUnitCostGhs({ purchasePriceGhs: 7 }), 7);
  assert.equal(getUnitCostGhs({ purchasePriceGhs: 0, purchasePriceGbp: 3 }), null);
  assert.equal(getUnitCostGhs({ purchasePriceCad: 5 }), null);
  assert.equal(getCostValue({ quantity: 3, purchasePriceGhs: 7 }), 21);
  assert.equal(getCostValue({ quantity: 3, price: 10, stockValue: 30 }), null);
});

test("the cost total is reliable only when enough items in stock have a cost", () => {
  const costed = Array.from({ length: 8 }, () => ({ quantity: 2, price: 10, purchasePriceGhs: 4 }));
  const uncosted = [{ quantity: 1, price: 50 }, { quantity: 1, price: 50 }];
  const outOfStock = [{ quantity: 0, price: 99 }];

  const reliable = summarizeStockValuation([...costed, ...uncosted, ...outOfStock]);
  assert.equal(reliable.inStockItems, 10);
  assert.equal(reliable.costedItems, 8);
  assert.equal(reliable.coverage, 0.8);
  assert.equal(reliable.costIsReliable, true);
  assert.equal(reliable.costValue, 64);
  assert.equal(reliable.sellingValue, 260);

  const thin = summarizeStockValuation([costed[0], ...uncosted]);
  assert.ok(thin.coverage < COST_COVERAGE_THRESHOLD);
  assert.equal(thin.costIsReliable, false);

  assert.equal(summarizeStockValuation([]).costIsReliable, false);
  assert.equal(summarizeStockValuation(outOfStock).costIsReliable, false);
});

test("coverage wording", () => {
  assert.equal(describeCostCoverage({ inStockItems: 907, costedItems: 2 }), "Cost price known for 2 of 907 items in stock");
  assert.equal(describeCostCoverage({ inStockItems: 1, costedItems: 1 }), "Cost price known for 1 of 1 item in stock");
});
