// Stock valuation rules (RB-15, RB-45). Pure helpers so the Stock page and, later,
// the Dashboard show the same figures.
//
// - Selling value is stock on hand × selling price, worked out from the item, not
//   the stored "stockValue" column (which is only refreshed on some writes).
// - Cost value only uses the cedi purchase price. GBP and CAD purchase prices are a
//   different currency and there is no stored exchange rate, so they never count as a
//   cedi cost.
// - A cost total is only shown as "the" stock value when enough of the items in
//   stock have a cedi cost price. Otherwise the selling value is shown and labelled.
import { getQuantity } from "./inventoryViewModel.js";

export const COST_COVERAGE_THRESHOLD = 0.8;

const toPositiveNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

const getStockOnHand = (item) => Math.max(0, getQuantity(item));

export const getUnitCostGhs = (item) => {
  const cost = toPositiveNumber(item?.purchasePriceGhs);
  return cost > 0 ? cost : null;
};

export const getSellingValue = (item) => getStockOnHand(item) * toPositiveNumber(item?.price);

export const getCostValue = (item) => {
  const unitCost = getUnitCostGhs(item);
  return unitCost === null ? null : getStockOnHand(item) * unitCost;
};

export const summarizeStockValuation = (items = []) => {
  let sellingValue = 0;
  let costValue = 0;
  let inStockItems = 0;
  let costedItems = 0;

  for (const item of Array.isArray(items) ? items : []) {
    sellingValue += getSellingValue(item);
    if (getStockOnHand(item) <= 0) continue;
    inStockItems += 1;
    const itemCost = getCostValue(item);
    if (itemCost === null) continue;
    costedItems += 1;
    costValue += itemCost;
  }

  const coverage = inStockItems ? costedItems / inStockItems : 0;
  return {
    sellingValue,
    costValue,
    inStockItems,
    costedItems,
    coverage,
    costIsReliable: inStockItems > 0 && coverage >= COST_COVERAGE_THRESHOLD,
  };
};

export const describeCostCoverage = ({ inStockItems, costedItems }) =>
  `Cost price known for ${costedItems} of ${inStockItems} item${inStockItems === 1 ? "" : "s"} in stock`;
