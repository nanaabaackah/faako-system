import { WATER_PRODUCTS } from "@faako/water-domain/waterProducts";
import { mergeWaterDashboards } from "@faako/water-domain/waterProductsView";

type Dashboard = Record<string, unknown> & {
  product?: Record<string, unknown> & { key?: string; pricing?: unknown };
  summary?: Record<string, unknown>;
};

// A product with no activity, shaped like the API's per-product dashboard.
const emptyDashboardFor = (template: Dashboard, product: Record<string, unknown>): Dashboard => ({
  ...template,
  product: { ...product, pricing: template.product?.pricing },
  summary: Object.fromEntries(Object.entries(template.summary || {}).map(([key, value]) => [
    key, typeof value === "number" ? 0 : value,
  ])),
  sales: [], collections: [], expenses: [], restocks: [], adjustments: [],
});

// GET /api/water?scope=all is answered the way the API does: each product's
// dashboard merged by the shared domain function. Any other request gets the
// per-product dashboard unchanged.
export const waterJson = (requestUrl: string, dashboard: Dashboard, byProduct: Record<string, Dashboard> = {}) => {
  if (new URL(requestUrl).searchParams.get("scope") !== "all") return dashboard;
  const key = dashboard.product?.key || "gwater-15pk";
  return mergeWaterDashboards(WATER_PRODUCTS.map((product) => (
    byProduct[product.key] || (product.key === key ? dashboard : emptyDashboardFor(dashboard, product))
  )));
};
