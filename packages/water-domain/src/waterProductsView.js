// All-products Water view (RW-03), shared by the API and the Water app so the
// merged response and the browser's period totals follow one definition.
import { buildWaterSummary } from "./waterReporting.js";

// Pack counts differ by product (a sachet pack is not a 15-pack), so stock and
// unit fields stay per product and are never added together.
export const WATER_PER_PRODUCT_SUMMARY_FIELDS = Object.freeze([
  "stockOnHand", "unitsRestocked", "unitsSold", "adjustmentUnits", "unitCost", "currentUnitCost",
]);
const PER_PRODUCT = new Set(WATER_PER_PRODUCT_SUMMARY_FIELDS);

const timeOf = (row) => new Date(row?.date || row?.paidAt || row?.createdAt || 0).getTime() || 0;
const byNewest = (left, right) => timeOf(right) - timeOf(left) || Number(right?.id || 0) - Number(left?.id || 0);

// Money totals add across products. A total that one product cannot state
// (null, e.g. profit without a cost basis) cannot be stated for all of them.
export const sumWaterSummaries = (summaries = []) => {
  const keys = new Set(summaries.flatMap((summary) => Object.keys(summary || {})));
  const total = {};
  for (const key of keys) {
    if (PER_PRODUCT.has(key)) continue;
    const values = summaries.map((summary) => summary?.[key]);
    if (values.every((value) => typeof value === "boolean")) {
      total[key] = values.every(Boolean);
    } else if (values.every((value) => typeof value === "number" && Number.isFinite(value))) {
      total[key] = values.reduce((sum, value) => sum + value, 0);
    } else if (values.some((value) => value === null) && values.every((value) => value === null || typeof value === "number")) {
      total[key] = null;
    }
  }
  return total;
};

const withProduct = (rows, productKey) => (rows || []).map((row) => ({ ...row, productKey: row.productKey || productKey }));

const activeOrderIds = (sales) => new Set(
  sales.filter((sale) => !sale.archivedAt).map((sale) => Number(sale.orderId ?? sale.id))
);

// Pass only dashboards that have ALREADY been filtered for the caller's role
// (presentWaterDashboard), so the merge can never add a field a per-product
// response lacked. Rows are tagged with their product for line-level actions.
export const mergeWaterDashboards = (presented = []) => {
  const [first] = presented;
  const rows = (field) => presented
    .flatMap((dashboard) => withProduct(dashboard[field], dashboard.product?.key))
    .sort(byNewest);
  const sales = rows("sales");
  const productCosts = Object.fromEntries(presented
    .filter((dashboard) => dashboard.product && Object.hasOwn(dashboard.product, "purchaseCost"))
    .map((dashboard) => [dashboard.product.key, dashboard.product.purchaseCost]));
  return {
    view: "all-products",
    businessUnit: first?.businessUnit,
    includedInCoreMetrics: first?.includedInCoreMetrics,
    permissions: first?.permissions,
    products: first?.products || presented.map((dashboard) => dashboard.product),
    ...(first?.productPricing ? { productPricing: first.productPricing } : {}),
    ...(first?.settings ? { settings: first.settings } : {}),
    ...(Object.keys(productCosts).length ? { productCosts } : {}),
    summary: { ...sumWaterSummaries(presented.map((dashboard) => dashboard.summary)), orderCount: activeOrderIds(sales).size },
    productSummaries: Object.fromEntries(presented.map((dashboard) => [dashboard.product?.key, dashboard.summary || {}])),
    sales,
    collections: rows("collections"),
    expenses: rows("expenses"),
    restocks: rows("restocks"),
    adjustments: rows("adjustments"),
  };
};

// Calendar presets for the dashboard (D9). Restock windows stay under Stock.
export const WATER_CALENDAR_PERIODS = Object.freeze([
  Object.freeze({ value: "today", label: "Today" }),
  Object.freeze({ value: "week", label: "Last 7 days" }),
  Object.freeze({ value: "month", label: "This month" }),
  Object.freeze({ value: "all", label: "All time" }),
]);

// Local-time [start, end) bounds; null means all time.
export const resolveWaterCalendarRange = (period, now = new Date()) => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (period === "today") return { start: today, end: tomorrow };
  if (period === "week") return { start: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6), end: tomorrow };
  if (period === "month") return { start: new Date(today.getFullYear(), today.getMonth(), 1), end: tomorrow };
  return null;
};

// Date-only values (YYYY-MM-DD) are calendar days, not UTC midnights.
const toLocalTime = (value) => {
  const text = String(value || "");
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])).getTime();
  const time = new Date(text).getTime();
  return Number.isFinite(time) ? time : null;
};

export const isWithinWaterRange = (value, range) => {
  if (!range) return true;
  const time = toLocalTime(value);
  return time !== null && time >= range.start.getTime() && time < range.end.getTime();
};

// Builds each product's summary from its own rows (its own cost basis and live
// stock), then adds the money totals. Collections are counted by paidAt.
export const buildWaterProductsSummary = ({
  productKeys = [], restocks = [], sales = [], expenses = [], adjustments = [], collections = [],
  currentCostPrices = {}, range = null,
} = {}) => {
  const byProduct = {};
  for (const key of productKeys) {
    const own = (rows) => rows.filter((row) => row.productKey === key);
    const inRange = (rows, field = "date") => rows.filter((row) => isWithinWaterRange(row[field], range));
    const rows = {
      restocks: own(restocks), sales: own(sales), expenses: own(expenses),
      adjustments: own(adjustments), collections: own(collections),
    };
    const currentCostPrice = Number(currentCostPrices[key]) > 0 ? Number(currentCostPrices[key]) : null;
    const live = buildWaterSummary({ ...rows, currentCostPrice });
    const tracked = buildWaterSummary({
      restocks: inRange(rows.restocks), sales: inRange(rows.sales), expenses: inRange(rows.expenses),
      adjustments: inRange(rows.adjustments), collections: inRange(rows.collections, "paidAt"),
      liveSummary: live, currentCostPrice,
    });
    byProduct[key] = { live, tracked };
  }
  const parts = Object.values(byProduct);
  return {
    live: sumWaterSummaries(parts.map((part) => part.live)),
    tracked: sumWaterSummaries(parts.map((part) => part.tracked)),
    byProduct,
  };
};
