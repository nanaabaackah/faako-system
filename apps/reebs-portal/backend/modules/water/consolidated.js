// All-products Water view (RW-03). Merges per-product dashboards that have
// ALREADY passed presentWaterDashboard, so a staff response can never gain a
// field its per-product responses did not have.

// Pack counts differ by product (a sachet pack is not a 15-pack), so stock and
// unit fields stay per product and are never added together.
const PER_PRODUCT_FIELDS = new Set([
  "stockOnHand", "unitsRestocked", "unitsSold", "adjustmentUnits", "unitCost", "currentUnitCost",
]);

const byNewest = (left, right) => {
  const time = (row) => new Date(row?.date || row?.paidAt || row?.createdAt || 0).getTime() || 0;
  return time(right) - time(left) || Number(right?.id || 0) - Number(left?.id || 0);
};

// Money totals are additive across products. A total that one product cannot
// state (null, e.g. profit without a cost basis) cannot be stated for all.
const sumSummaries = (summaries) => {
  const keys = new Set(summaries.flatMap((summary) => Object.keys(summary || {})));
  const total = {};
  for (const key of keys) {
    if (PER_PRODUCT_FIELDS.has(key)) continue;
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

const activeOrderIds = (sales) => new Set(
  sales.filter((sale) => !sale.archivedAt).map((sale) => Number(sale.orderId ?? sale.id))
);

export const mergeWaterDashboards = (presented = []) => {
  const [first] = presented;
  const sales = presented.flatMap((dashboard) => dashboard.sales || []).sort(byNewest);
  const productSummaries = Object.fromEntries(presented.map((dashboard) => [
    dashboard.product?.key,
    dashboard.summary || {},
  ]));
  return {
    view: "all-products",
    businessUnit: first?.businessUnit,
    includedInCoreMetrics: first?.includedInCoreMetrics,
    permissions: first?.permissions,
    products: first?.products || presented.map((dashboard) => dashboard.product),
    ...(first?.productPricing ? { productPricing: first.productPricing } : {}),
    summary: { ...sumSummaries(presented.map((dashboard) => dashboard.summary)), orderCount: activeOrderIds(sales).size },
    productSummaries,
    sales,
    collections: presented.flatMap((dashboard) => dashboard.collections || []).sort(byNewest),
    expenses: presented.flatMap((dashboard) => dashboard.expenses || []).sort(byNewest),
  };
};
