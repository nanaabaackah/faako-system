import { buildWaterPricingPermissions } from "../../functions/_shared/waterPricing.js";

const SALES_ACTIONS = new Set(["sale", "create_order", "update_sale", "delete_sale", "create_customer", "record_collection", "apply_customer_credit"]);
const STAFF_PRICING_FIELDS = [
  "currency", "retailPrice", "bulkPrice", "companyPrice", "bulkThreshold", "discountLimitBps",
  "configurationErrorCode",
];
const pick = (record, fields) => Object.fromEntries(
  fields.filter((field) => Object.hasOwn(record || {}, field)).map((field) => [field, record[field]])
);

export const canWriteWaterAction = (role, action) => {
  const normalizedRole = String(role || "").trim().toLowerCase();
  return normalizedRole === "owner" || normalizedRole === "admin"
    || (normalizedRole === "water" && SALES_ACTIONS.has(action));
};

// Apply only at the HTTP response boundary. Stock validation and cost snapshots
// must continue using the full, server-private ledger inside the transaction.
export const presentWaterDashboard = (dashboard, role) => {
  // Keep this boundary restricted even if reused by another route.
  const permissions = {
    ...buildWaterPricingPermissions(canWriteWaterAction(role, "restock") ? role : null),
    canRecordSales: canWriteWaterAction(role, "sale"),
    canReconcilePayments: canWriteWaterAction(role, "correct_collection"),
  };
  if (permissions.canViewFinance && permissions.canViewCost) {
    return { ...dashboard, permissions };
  }
  return {
    // Settings hold no money or cost: staff need the payment methods and terms.
    ...pick(dashboard, ["scope", "businessUnit", "includedInCoreMetrics", "products", "settings"]),
    permissions,
    product: {
      ...pick(dashboard.product, ["key", "name", "packSize", "unit", "pricingConfigured"]),
      pricing: pick(dashboard.product?.pricing, STAFF_PRICING_FIELDS),
    },
    ...(dashboard.productPricing ? {
      productPricing: Object.fromEntries(Object.entries(dashboard.productPricing).map(([key, pricing]) => [
        key, pick(pricing, STAFF_PRICING_FIELDS),
      ])),
    } : {}),
    summary: pick(dashboard.summary, ["stockOnHand", "unitsRestocked", "unitsSold", "adjustmentUnits"]),
    restocks: (dashboard.restocks || []).map((row) => pick(row, [
      "id", "productKey", "productName", "quantity", "date", "createdAt",
    ])),
    sales: (dashboard.sales || []).map((row) => pick(row, [
      "id", "orderId", "dueDate", "productKey", "productName", "quantity", "saleChannel", "paymentMethod",
      "paymentStatus", "paymentReference", "providerReference", "discountType", "discountValue",
      "discountAmount", "unitPrice", "standardUnitPrice", "totalAmount", "customerId",
      "customerName", "notes", "date", "paidAt", "createdAt", "updatedAt",
      "amountPaidCents", "collectedCents", "balanceDueCents", "applicationCount",
      "legacyPaidCents", "legacyPaymentCompatibility",
    ])),
    collections: (dashboard.collections || []).map((row) => pick(row, [
      "id", "applicationId", "saleId", "productKey", "customerId", "customerName", "reference",
      "providerReference", "method", "amountCents", "currency", "paidAt", "status", "applicationStatus",
      "cashReceivedCents", "isCreditApplication", "appliedAt",
    ])),
    expenses: [],
    adjustments: (dashboard.adjustments || []).map((row) => pick(row, [
      "id", "productKey", "productName", "quantityDelta", "reason", "date", "createdAt",
    ])),
    priceHistory: (dashboard.priceHistory || []).map((row) => pick(row, [
      "id", "priceType", "previousPriceCents", "newPriceCents", "changedAt",
      "changedByName", "source",
    ])),
  };
};
