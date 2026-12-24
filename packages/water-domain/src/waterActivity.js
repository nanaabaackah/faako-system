// Water activity log (RW-12): presents Water audit events for owners and
// admins. Only the fields a person needs are kept; raw metadata (which can hold
// before/after records with costs) never leaves the API.
import { getWaterProduct } from "./waterProducts.js";
import { WATER_CORRECTION_LABELS, getWaterReport } from "./waterReports.js";

export const WATER_ACTIVITY_GROUPS = Object.freeze([
  Object.freeze({ value: "all", label: "All activity", patterns: ["WATER\\_%"] }),
  Object.freeze({ value: "orders", label: "Orders", patterns: ["WATER\\_ORDER\\_%", "WATER\\_SALE\\_%"] }),
  Object.freeze({ value: "payments", label: "Payments", patterns: ["WATER\\_COLLECTION\\_%", "WATER\\_CUSTOMER\\_CREDIT\\_%", "WATER\\_PAYMENT\\_%"] }),
  Object.freeze({ value: "stock", label: "Stock", patterns: ["WATER\\_RESTOCK\\_%", "WATER\\_ADJUSTMENT\\_%", "WATER\\_EXPENSE\\_%", "WATER\\_PRICES\\_%"] }),
  Object.freeze({ value: "customers", label: "Customers", patterns: ["WATER\\_CUSTOMER\\_CREATED"] }),
  Object.freeze({ value: "admin", label: "Settings and exports", patterns: ["WATER\\_SETTINGS\\_%", "WATER\\_REPORT\\_%"] }),
]);
export const getWaterActivityGroup = (value) => WATER_ACTIVITY_GROUPS.find((group) => group.value === value) || null;

const LABELS = Object.freeze({
  WATER_ORDER_CREATED: "Order recorded",
  WATER_SALE_CREATED: "Order line recorded",
  WATER_SALE_CORRECTED: "Order line corrected",
  WATER_SALE_ARCHIVED: "Order line archived",
  WATER_SALE_PRICE_RECALCULATED: "Order line repriced",
  WATER_COLLECTION_RECORDED: "Payment recorded",
  WATER_CUSTOMER_CREDIT_APPLIED: "Customer credit used",
  WATER_PAYMENT_REPLACED: "Payment replaced",
  WATER_PAYMENT_REVERSED: "Payment reversed",
  WATER_PAYMENT_REALLOCATED: "Payment moved",
  WATER_PAYMENT_LEGACY_CONFIRMED: "Legacy payment confirmed",
  WATER_PAYMENT_LEGACY_UNPAID: "Legacy payment marked unpaid",
  WATER_RESTOCK_CREATED: "Restock recorded",
  WATER_RESTOCK_CORRECTED: "Restock corrected",
  WATER_RESTOCK_ARCHIVED: "Restock archived",
  WATER_RESTOCK_COST_BASIS_CORRECTED: "Restock cost corrected",
  WATER_ADJUSTMENT_CREATED: "Stock adjusted",
  WATER_ADJUSTMENT_CORRECTED: "Stock adjustment corrected",
  WATER_ADJUSTMENT_ARCHIVED: "Stock adjustment archived",
  WATER_EXPENSE_CREATED: "Expense recorded",
  WATER_EXPENSE_CORRECTED: "Expense corrected",
  WATER_EXPENSE_ARCHIVED: "Expense archived",
  WATER_PRICES_UPDATED: "Prices changed",
  WATER_CUSTOMER_CREATED: "Customer created",
  WATER_SETTINGS_UPDATED: "Settings changed",
  WATER_REPORT_EXPORTED: "Report exported",
});

const cedis = (cents) => `GH₵${(Number(cents) / 100).toFixed(2)}`;
const productName = (key) => getWaterProduct(key)?.name || null;
const PRICE_LABELS = { retail: "Retail price", bulk: "Bulk price", company: "Company price" };
const SETTING_LABELS = { creditTermsDays: "Credit terms", "paymentMethods.momo": "MoMo", "paymentMethods.credit": "Pay later" };

const describeSetting = (change) => {
  const [, productKey, field] = String(change.setting).split(".");
  const value = (raw) => typeof raw === "boolean" ? (raw ? "on" : "off")
    : change.setting === "creditTermsDays" ? `${raw} days` : String(raw);
  const label = SETTING_LABELS[change.setting]
    || (field === "name" ? `${productName(productKey) || productKey} name` : field === "bulkThreshold" ? `${productName(productKey) || productKey} bulk price from` : change.setting);
  return `${label}: ${value(change.from)} → ${value(change.to)}`;
};

const details = (action, metadata = {}) => {
  const parts = [];
  if (metadata.productKey && productName(metadata.productKey)) parts.push(productName(metadata.productKey));
  if (action === "WATER_ORDER_CREATED" && Number.isFinite(Number(metadata.totalAmount))) parts.push(cedis(metadata.totalAmount));
  if (action === "WATER_SALE_CREATED" && metadata.orderId) parts.push(`Order #${metadata.orderId}`);
  if (["WATER_COLLECTION_RECORDED", "WATER_CUSTOMER_CREDIT_APPLIED"].includes(action) && Number.isFinite(Number(metadata.amountCents))) {
    parts.push(cedis(metadata.amountCents));
    if (Number(metadata.customerCreditCents) > 0) parts.push(`${cedis(metadata.customerCreditCents)} kept as credit`);
  }
  if (action.startsWith("WATER_PAYMENT_") && metadata.reason) parts.push(metadata.reason);
  if (action === "WATER_SETTINGS_UPDATED") parts.push(...(metadata.changes || []).map(describeSetting));
  if (action === "WATER_PRICES_UPDATED") {
    parts.push(...(metadata.changes || []).map((change) => `${PRICE_LABELS[change.priceType] || change.priceType}: ${
      change.previousPriceCents === null || change.previousPriceCents === undefined ? "not set" : cedis(change.previousPriceCents)} → ${cedis(change.newPriceCents)}`));
  }
  if (action === "WATER_REPORT_EXPORTED") {
    parts.push(getWaterReport(metadata.report)?.label || metadata.report);
    parts.push(metadata.from || metadata.to ? `${metadata.from || "start"} to ${metadata.to || "today"}` : "All dates");
    if (metadata.includePhone) parts.push("with phone numbers");
  }
  return parts.filter(Boolean);
};

const TARGET_LABELS = { waterSale: "Order line", waterOrder: "Order", waterRestock: "Restock", waterExpense: "Expense",
  waterAdjustment: "Adjustment", customer: "Customer", paymentRecord: "Payment" };

export const presentWaterActivity = (row = {}) => {
  const action = String(row.action || "");
  const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const target = TARGET_LABELS[row.targetType] && row.targetId ? `${TARGET_LABELS[row.targetType]} #${row.targetId}` : null;
  return {
    id: Number(row.id),
    at: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
    action,
    label: LABELS[action] || WATER_CORRECTION_LABELS[action.replace("WATER_PAYMENT_", "")] || action.replace(/^WATER_/, "").replace(/_/g, " ").toLowerCase(),
    actor: row.userName || row.actorLabel || (row.userId ? `User #${row.userId}` : "System"),
    target,
    details: details(action, metadata),
  };
};
