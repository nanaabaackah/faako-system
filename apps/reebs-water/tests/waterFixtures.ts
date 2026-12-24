// Rich synthetic Water data for browser checks: two products, a mixed order,
// partial, paid, overdue and legacy orders, receipts and credit. No real data.
import { type Page } from "@playwright/test";
import { mergeWaterDashboards } from "@faako/water-domain/waterProductsView";
import { buildWaterReport } from "@faako/water-domain/waterReports";
import { WATER_DEFAULT_SETTINGS } from "@faako/water-domain/waterSettings";

export const owner = { id: 1, fullName: "Ama Owner", role: "owner", email: "owner@example.test" };
export const staff = { id: 2, fullName: "Kojo Staff", role: "water", email: "staff@example.test" };
const day = (offset: number) => { const v = new Date(); v.setUTCDate(v.getUTCDate() + offset); return v.toISOString().slice(0, 10); };
const perms = { canRecordSales: true, canManagePricing: true, canOverridePrice: true, canViewCost: true, canViewFinance: true, canReconcilePayments: true };
const line = (id: number, orderId: number, productKey: string, qty: number, unit: number, extra: Record<string, unknown> = {}) => ({
  id, orderId, productKey, productName: productKey === "gwater-15pk" ? "15pk Gwater" : "30pcs sachet water", quantity: qty, unitPrice: unit,
  standardUnitPrice: unit, totalAmount: qty * unit, unitCostAtSaleCents: 1800, customerId: 2, customerName: "Ama Mensah", customerPhone: "0241234567",
  saleChannel: "retail", paymentMethod: "credit", paymentStatus: "unpaid", amountPaidCents: 0, collectedCents: 0, balanceDueCents: qty * unit,
  applicationCount: 0, dueDate: null, date: day(-12), createdAt: `${day(-12)}T09:00:00Z`, updatedAt: `${day(-12)}T09:00:00Z`, ...extra,
});
const receipt = (id: number, saleId: number, productKey: string, amount: number, extra: Record<string, unknown> = {}) => ({
  id, applicationId: id + 1000, saleId, productKey, customerId: 2, customerName: "Ama Mensah", reference: `WATER-${id}`, method: "Cash",
  source: "MANUAL", verificationStatus: "MANUAL", status: "PAID", applicationStatus: "APPLIED", amountCents: amount, receiptAmountCents: amount,
  cashReceivedCents: amount, paidAt: `${day(-6)}T10:00:00Z`, appliedAt: `${day(-6)}T10:00:00Z`, ...extra,
});
const summary = { stockOnHand: 42, unitsRestocked: 120, unitsSold: 78, adjustmentUnits: 0, revenue: 210600, restockSpend: 216000, extraExpenses: 4500,
  costOfGoodsSold: 140400, grossProfit: 70200, netProfit: 65700, cashCollected: 150000, outstandingCredit: 60600, cashSalesTotal: 90000,
  momoSalesTotal: 60000, pendingCash: 0, pendingMomo: 0, cashPosition: -70500, inventoryValue: 75600, profitabilityAvailable: true, missingCostSaleCount: 0 };
const productDashboard = (key: string, name: string, sales: unknown[], collections: unknown[]) => ({
  permissions: perms, settings: { ...WATER_DEFAULT_SETTINGS, creditTermsDays: 14 },
  product: { key, name, inventoryProductId: 9, linkedVendorIds: [], purchaseCost: 1800, pricingConfigured: true,
    pricing: { retailPrice: 2700, bulkPrice: 2600, companyPrice: 2500, bulkThreshold: 10, discountLimitBps: 1000 } },
  summary, sales, collections,
  restocks: [
    { id: 11, quantity: 60, unitCost: 1800, totalCost: 108000, vendorName: "Gwater Depot", date: day(-20), createdAt: `${day(-20)}T08:00:00Z`, notes: "Weekly stock" },
    { id: 12, quantity: 60, unitCost: 1800, totalCost: 108000, vendorName: "Gwater Depot", date: day(-5), createdAt: `${day(-5)}T08:00:00Z` },
  ],
  expenses: [{ id: 21, amount: 4500, category: "Transport", description: "Delivery fuel", date: day(-4), createdAt: `${day(-4)}T08:00:00Z` }],
  adjustments: [{ id: 31, quantity: -2, reason: "Damaged packs", date: day(-3), createdAt: `${day(-3)}T08:00:00Z` }],
});
const gSales = [
  line(81, 81, "gwater-15pk", 4, 2700, { paymentStatus: "paid", paymentMethod: "cash", amountPaidCents: 10800, collectedCents: 10800, balanceDueCents: 0, applicationCount: 1, date: day(-2) }),
  line(82, 82, "gwater-15pk", 10, 2600, { saleChannel: "retail", dueDate: day(-1), date: day(-15), customerName: "Kofi Boateng", customerId: 3 }),
  line(83, 83, "gwater-15pk", 2, 2700, { date: day(-9), amountPaidCents: 2000, collectedCents: 2000, balanceDueCents: 3400, paymentStatus: "partial", dueDate: day(5), applicationCount: 1 }),
  line(84, 84, "gwater-15pk", 3, 2500, { saleChannel: "company", customerName: "Accra Offices Ltd", customerId: 4, paymentMethod: "momo", paymentStatus: "paid", amountPaidCents: 7500, collectedCents: 7500, balanceDueCents: 0, date: day(-1) }),
  line(85, 85, "gwater-15pk", 1, 2700, { paymentStatus: "paid", balanceDueCents: 0, legacyPaymentCompatibility: true, legacyPaidCents: 2700, date: day(-40), customerName: "Walk-in", customerId: null }),
  line(86, 86, "gwater-15pk", 2, 2700, { date: day(-1), customerName: "Efua Asante with a very long customer name for wrapping", customerId: 5 }),
];
const sSales = [
  line(87, 86, "sachet-water-30pk", 3, 1200, { date: day(-1), customerName: "Efua Asante with a very long customer name for wrapping", customerId: 5 }),
  line(88, 88, "sachet-water-30pk", 5, 1200, { paymentStatus: "paid", paymentMethod: "cash", amountPaidCents: 6000, collectedCents: 6000, balanceDueCents: 0, applicationCount: 1, date: day(-3) }),
];
const gCollections = [
  receipt(501, 81, "gwater-15pk", 10800, { receiptAmountCents: 12800, cashReceivedCents: 12800 }),
  receipt(502, 83, "gwater-15pk", 2000, { method: "Mobile Money", providerReference: "MM-55821" }),
  receipt(503, 84, "gwater-15pk", 7500, { method: "Mobile Money", customerId: 4, customerName: "Accra Offices Ltd" }),
  receipt(504, 83, "gwater-15pk", 1000, { applicationStatus: "REVERSED", supersededAt: `${day(-5)}T10:00:00Z`, correctionReason: "Wrong amount entered." }),
];
const sCollections = [receipt(505, 88, "sachet-water-30pk", 6000)];
const dashboards: Record<string, ReturnType<typeof productDashboard>> = {
  "gwater-15pk": productDashboard("gwater-15pk", "15pk Gwater", gSales, gCollections),
  "sachet-water-30pk": productDashboard("sachet-water-30pk", "30pcs sachet water", sSales, sCollections),
};
const credits = {
  availableCents: 2000,
  available: [{ id: 501, reference: "WATER-501", paidAt: `${day(-6)}T10:00:00Z`, customerId: 2, customerName: "Ama Mensah", availableCents: 2000 }],
  needingReviewCents: 700,
  needingReview: [{ id: 41, reference: "WATER-REVIEW-41", paidAt: `${day(-30)}T10:00:00Z`, customerId: 3, customerName: "Kofi Boateng", heldCents: 700,
    reason: "Part of this payment was reversed without a recorded correction." }],
};
const allView = () => ({ ...mergeWaterDashboards(["gwater-15pk", "sachet-water-30pk"].map((key) => dashboards[key])), credits, view: "all-products",
  settings: { ...WATER_DEFAULT_SETTINGS, creditTermsDays: 14, products: [
    { key: "gwater-15pk", defaultName: "15pk Gwater", name: "15pk Gwater", bulkThreshold: 10 },
    { key: "sachet-water-30pk", defaultName: "30pcs sachet water", name: "30pcs sachet water", bulkThreshold: 10 }] } });
const customers = [
  { id: 2, name: "Ama Mensah", phone: "0241234567" }, { id: 3, name: "Kofi Boateng", phone: "0209876543" },
  { id: 4, name: "Accra Offices Ltd", phone: "0302123456" }, { id: 5, name: "Efua Asante with a very long customer name for wrapping", phone: null },
];
const activity = { entries: [
  { id: 44, at: `${day(-1)}T09:30:00Z`, action: "WATER_SETTINGS_UPDATED", label: "Settings changed", actor: "Ama Owner", target: null, details: ["Credit terms: 14 days → 30 days", "MoMo: on → off"] },
  { id: 43, at: `${day(-2)}T11:00:00Z`, action: "WATER_COLLECTION_RECORDED", label: "Payment recorded", actor: "Kojo Staff", target: "Order line #81", details: ["15pk Gwater", "GH₵108.00", "GH₵20.00 kept as credit"] },
  { id: 42, at: `${day(-3)}T12:00:00Z`, action: "WATER_PRICES_UPDATED", label: "Prices changed", actor: "Ama Owner", target: "15pk Gwater", details: ["Retail price: GH₵26.00 → GH₵27.00"] },
], nextBefore: 42 };

export const install = async (page: Page, user: typeof owner | null = owner) => {
  if (user) await page.addInitScript((value) => localStorage.setItem("reebs_auth_user", JSON.stringify(value)), user);
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.split("/").pop();
    if (["authSession", "session"].includes(endpoint || "")) return user ? route.fulfill({ json: user }) : route.fulfill({ status: 401, json: { error: "Not signed in" } });
    if (endpoint === "customers") {
      if (url.searchParams.has("id")) {
        const id = Number(url.searchParams.get("id"));
        const customer = customers.find((entry) => entry.id === id) || customers[0];
        const waterSales = [...gSales, ...sSales].filter((sale) => Number(sale.customerId) === id);
        return route.fulfill({ json: { scope: "water", customer: { ...customer, email: "" }, permissions: { canEditCustomer: true },
          waterTotals: { sales: waterSales.length, revenue: waterSales.reduce((t, s) => t + s.totalAmount, 0), outstandingCents: waterSales.reduce((t, s) => t + s.balanceDueCents, 0), legacyPaidCents: 0 },
          waterCredit: id === 2 ? { availableCents: 2000, needingReviewCents: 0, needingReview: [] } : { availableCents: 0, needingReviewCents: 0, needingReview: [] }, waterSales } });
      }
      return route.fulfill({ json: customers });
    }
    if (endpoint !== "water") return route.fulfill({ json: [] });
    if (route.request().method() !== "GET") return route.fulfill({ json: allView() });
    if (url.searchParams.has("activity")) return route.fulfill({ json: activity });
    const report = url.searchParams.get("report");
    if (report) {
      const data = allView();
      const built = buildWaterReport(report, { ...data, corrections: [{ id: 1, type: "REPLACED", reason: "Wrong amount entered.", createdAt: `${day(-5)}T10:00:00Z`, createdBy: "Ama Owner", reference: "WATER-504", saleId: 83, previousAmountCents: 1000, newAmountCents: 2000, productKey: "gwater-15pk" }] },
        { from: url.searchParams.get("from"), to: url.searchParams.get("to"), phones: new Map(customers.map((c) => [c.id, c.phone])) });
      return route.fulfill({ json: { report: built } });
    }
    if (url.searchParams.get("scope") === "all") return route.fulfill({ json: allView() });
    const key = url.searchParams.get("productKey") || "gwater-15pk";
    return route.fulfill({ json: dashboards[key] || dashboards["gwater-15pk"] });
  });
};

