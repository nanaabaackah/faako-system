// Water reports (RW-09). The API builds every report here from the same rows
// and summary function as the dashboard, so a report total and the matching
// dashboard figure cannot drift apart. Amounts are integer pesewas.
import { getWaterProduct } from "./waterProducts.js";
import { buildWaterSummary } from "./waterReporting.js";
import { WATER_TIME_ZONE, toWaterBusinessDay } from "./waterSettings.js";

export const WATER_REPORTS = Object.freeze([
  Object.freeze({ value: "sales", label: "Sales by product", period: "Order date" }),
  Object.freeze({ value: "payments", label: "Payments received", period: "Payment date" }),
  Object.freeze({ value: "outstanding", label: "Outstanding and ageing", period: null, phones: true }),
  Object.freeze({ value: "credits", label: "Customer credit", period: null, phones: true }),
  Object.freeze({ value: "reconciliation", label: "Corrections and moves", period: "Correction date" }),
]);
export const getWaterReport = (key) => WATER_REPORTS.find((report) => report.value === key) || null;

const sum = (rows, pick) => rows.reduce((total, row) => total + (Number(pick(row)) || 0), 0);
const count = (value, word) => `${value} ${word}${value === 1 ? "" : "s"}`;
const productName = (key, products = []) =>
  products.find((product) => product.key === key)?.name || getWaterProduct(key)?.name || key || "Water";

// Inclusive Ghana calendar days; a missing bound is open.
export const isWithinWaterDays = (value, { from = null, to = null } = {}) => {
  const day = toWaterBusinessDay(value);
  if (!day) return false;
  return (!from || day >= from) && (!to || day <= to);
};

const daysBetween = (fromDay, toDay) =>
  Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000);

// One row per receipt, from the per-line collection rows the API returns.
// Applied rows say where the money is now; the rest of the receipt is credit.
// `receivedCents` counts the receipt's cash once (the dashboard's rule), and is
// 0 for a corrected receipt.
export const groupWaterReceipts = (collections = [], lines = []) => {
  const lineById = new Map(lines.map((line) => [Number(line.id), line]));
  const receipts = new Map();
  for (const row of collections) {
    const id = Number(row.id);
    if (!receipts.has(id)) {
      receipts.set(id, {
        id, reference: row.providerReference || row.reference, method: row.method, paidAt: row.paidAt,
        customerId: row.customerId ?? null, customerName: row.customerName || "Walk-in",
        amountCents: Number(row.receiptAmountCents) || 0,
        source: row.source, verificationStatus: row.verificationStatus, supersededAt: row.supersededAt || null,
        correctionReason: row.correctionReason || null, reallocationReason: row.reallocationReason || null,
        receivedCents: 0, applied: [],
      });
    }
    if (row.applicationStatus === "APPLIED" && row.status === "PAID") {
      const receipt = receipts.get(id);
      const line = lineById.get(Number(row.saleId)) || { id: row.saleId, productKey: row.productKey };
      receipt.applied.push({ line, amountCents: Number(row.amountCents), viaCredit: Boolean(row.isCreditApplication) });
      receipt.receivedCents += Number(row.cashReceivedCents ?? row.amountCents) || 0;
    }
  }
  return [...receipts.values()].map((receipt) => {
    const appliedCents = sum(receipt.applied, (entry) => entry.amountCents);
    const status = receipt.supersededAt ? "Corrected"
      : !receipt.applied.length ? "Credit only"
        : receipt.reallocationReason ? "Moved" : "Applied";
    return { ...receipt, appliedCents, creditCents: receipt.supersededAt ? 0 : Math.max(0, receipt.amountCents - appliedCents), status };
  }).sort((left, right) => new Date(right.paidAt) - new Date(left.paidAt) || right.id - left.id);
};

const salesReport = ({ sales = [], products = [] }, period) => {
  const inPeriod = sales.filter((sale) => !sale.archivedAt && isWithinWaterDays(sale.date, period));
  const keys = [...new Set([...products.map((product) => product.key), ...inPeriod.map((sale) => sale.productKey)])];
  const rowFor = (rows) => {
    const summary = buildWaterSummary({ sales: rows });
    return {
      orders: new Set(rows.map((sale) => Number(sale.orderId ?? sale.id))).size,
      packs: summary.unitsSold,
      salesCents: summary.revenue,
      discountCents: sum(rows, (sale) => sale.discountAmount),
      cashSalesCents: summary.cashSalesTotal,
      momoSalesCents: summary.momoSalesTotal,
      payLaterSalesCents: summary.creditSalesTotal,
      paidCents: sum(rows, (sale) => sale.collectedCents ?? sale.amountPaidCents),
      balanceCents: summary.outstandingBalance,
    };
  };
  const rows = keys.map((key) => ({ product: productName(key, products), ...rowFor(inPeriod.filter((sale) => sale.productKey === key)) }));
  // Packs differ by product, so the total row leaves them out.
  const total = rowFor(inPeriod);
  return {
    columns: [
      { key: "product", label: "Product", type: "text" },
      { key: "orders", label: "Orders", type: "count" },
      { key: "packs", label: "Packs sold", type: "count", perProduct: true },
      { key: "salesCents", label: "Sales", type: "money" },
      { key: "discountCents", label: "Discounts", type: "money" },
      { key: "cashSalesCents", label: "Cash sales", type: "money" },
      { key: "momoSalesCents", label: "MoMo sales", type: "money" },
      { key: "payLaterSalesCents", label: "Pay-later sales", type: "money" },
      { key: "paidCents", label: "Paid so far", type: "money" },
      { key: "balanceCents", label: "Balance due", type: "money" },
    ],
    rows,
    totals: { product: "All products", ...total, packs: null },
    notes: ["An order with several products counts once in the total and once for each of its products."],
  };
};

const paymentsReport = ({ collections = [], sales = [], products = [] }, period) => {
  const receipts = groupWaterReceipts(collections, sales).filter((receipt) => isWithinWaterDays(receipt.paidAt, period));
  const rows = receipts.map((receipt) => ({
    paidAt: toWaterBusinessDay(receipt.paidAt),
    reference: receipt.reference || "",
    customer: receipt.customerName,
    method: receipt.method || "",
    receivedCents: receipt.receivedCents,
    appliedCents: receipt.supersededAt ? 0 : receipt.appliedCents,
    creditCents: receipt.creditCents,
    status: receipt.status,
    orders: receipt.applied.map((entry) => `#${entry.line.orderId ?? entry.line.id} ${productName(entry.line.productKey, products)}`).join("; "),
  }));
  return {
    columns: [
      { key: "paidAt", label: "Date", type: "date" },
      { key: "reference", label: "Reference", type: "text" },
      { key: "customer", label: "Customer", type: "text" },
      { key: "method", label: "Method", type: "text" },
      { key: "receivedCents", label: "Received", type: "money" },
      { key: "appliedCents", label: "On orders", type: "money" },
      { key: "creditCents", label: "Kept as credit", type: "money" },
      { key: "status", label: "Status", type: "text" },
      { key: "orders", label: "Orders paid", type: "text" },
    ],
    rows,
    totals: {
      paidAt: count(rows.length, "payment"),
      receivedCents: sum(rows, (row) => row.receivedCents),
      appliedCents: sum(rows, (row) => row.appliedCents),
      creditCents: sum(rows, (row) => row.creditCents),
    },
    notes: ["A corrected payment is listed for the record but is not counted as received."],
  };
};

const AGEING = Object.freeze([
  { key: "notDueCents", label: "Not yet due" },
  { key: "overdue30Cents", label: "1–30 days overdue", max: 30 },
  { key: "overdue60Cents", label: "31–60 days overdue", max: 60 },
  { key: "overdue90Cents", label: "61–90 days overdue", max: 90 },
  { key: "overdueOver90Cents", label: "Over 90 days overdue", max: Infinity },
  { key: "noDueDateCents", label: "No due date" },
]);

// As of today. Legacy orders without a due date are never aged (D5).
const outstandingReport = ({ sales = [] }, { today, phones = null }) => {
  const customers = new Map();
  for (const line of sales) {
    const balance = Number(line.balanceDueCents) || 0;
    if (line.archivedAt || balance <= 0) continue;
    const key = line.customerId ? `id:${line.customerId}` : `name:${line.customerName || "Walk-in"}`;
    if (!customers.has(key)) {
      customers.set(key, { customerId: line.customerId ?? null, customer: line.customerName || "Walk-in", orders: new Set(),
        balanceCents: 0, oldestDueDate: null, ...Object.fromEntries(AGEING.map((bucket) => [bucket.key, 0])) });
    }
    const entry = customers.get(key);
    entry.orders.add(Number(line.orderId ?? line.id));
    entry.balanceCents += balance;
    const due = line.dueDate ? toWaterBusinessDay(line.dueDate) : null;
    if (!due) entry.noDueDateCents += balance;
    else {
      if (!entry.oldestDueDate || due < entry.oldestDueDate) entry.oldestDueDate = due;
      const late = daysBetween(due, today);
      if (late <= 0) entry.notDueCents += balance;
      else entry[AGEING.find((bucket) => bucket.max && late <= bucket.max).key] += balance;
    }
  }
  const rows = [...customers.values()]
    .map(({ orders, ...entry }) => ({
      ...entry, openOrders: orders.size,
      ...(phones ? { phone: (entry.customerId && phones.get(Number(entry.customerId))) || "" } : {}),
    }))
    .sort((left, right) => right.balanceCents - left.balanceCents || left.customer.localeCompare(right.customer));
  return {
    columns: [
      { key: "customer", label: "Customer", type: "text" },
      ...(phones ? [{ key: "phone", label: "Phone", type: "text" }] : []),
      { key: "openOrders", label: "Open orders", type: "count" },
      { key: "balanceCents", label: "Balance due", type: "money" },
      ...AGEING.map((bucket) => ({ key: bucket.key, label: bucket.label, type: "money" })),
      { key: "oldestDueDate", label: "Oldest due date", type: "date" },
    ],
    rows,
    totals: {
      customer: count(rows.length, "customer"),
      openOrders: sum(rows, (row) => row.openOrders),
      balanceCents: sum(rows, (row) => row.balanceCents),
      ...Object.fromEntries(AGEING.map((bucket) => [bucket.key, sum(rows, (row) => row[bucket.key])])),
    },
    notes: ["Orders recorded before due dates existed have no due date and are not aged."],
  };
};

const creditsReport = ({ credits = null }, { phones = null }) => {
  const customers = new Map();
  const entryFor = (customerId, customerName) => {
    const key = Number(customerId);
    if (!customers.has(key)) {
      customers.set(key, { customerId: key, customer: customerName || "Customer", availableCents: 0, payments: 0, reviewCents: 0 });
    }
    return customers.get(key);
  };
  for (const row of credits?.available || []) {
    const entry = entryFor(row.customerId, row.customerName);
    entry.availableCents += Number(row.availableCents) || 0;
    entry.payments += 1;
  }
  for (const row of credits?.needingReview || []) entryFor(row.customerId, row.customerName).reviewCents += Number(row.heldCents) || 0;
  const rows = [...customers.values()]
    .map((entry) => ({ ...entry, ...(phones ? { phone: phones.get(entry.customerId) || "" } : {}) }))
    .sort((left, right) => right.availableCents - left.availableCents || left.customer.localeCompare(right.customer));
  return {
    columns: [
      { key: "customer", label: "Customer", type: "text" },
      ...(phones ? [{ key: "phone", label: "Phone", type: "text" }] : []),
      { key: "availableCents", label: "Credit available", type: "money" },
      { key: "payments", label: "Payments holding it", type: "count" },
      { key: "reviewCents", label: "Credit needing review", type: "money" },
    ],
    rows,
    totals: {
      customer: count(rows.length, "customer"),
      availableCents: sum(rows, (row) => row.availableCents),
      payments: sum(rows, (row) => row.payments),
      reviewCents: sum(rows, (row) => row.reviewCents),
    },
    notes: ["Credit needing review cannot be used until an owner or admin reviews the payment."],
  };
};

export const WATER_CORRECTION_LABELS = Object.freeze({
  REPLACED: "Replaced", REVERSED: "Reversed", REALLOCATED: "Moved",
  LEGACY_CONFIRMED: "Legacy payment confirmed", LEGACY_UNPAID: "Legacy payment marked unpaid",
});

const reconciliationReport = ({ corrections = [], sales = [], products = [] }) => {
  const legacy = sales.filter((line) => !line.archivedAt && line.legacyPaymentCompatibility);
  return {
    columns: [
      { key: "createdAt", label: "Date", type: "date" },
      { key: "type", label: "Change", type: "text" },
      { key: "reference", label: "Payment", type: "text" },
      { key: "replacement", label: "Replaced by", type: "text" },
      { key: "order", label: "Order line", type: "text" },
      { key: "reason", label: "Reason", type: "text" },
      { key: "actor", label: "By", type: "text" },
    ],
    rows: corrections.map((row) => ({
      createdAt: toWaterBusinessDay(row.createdAt),
      type: WATER_CORRECTION_LABELS[row.correctionType] || row.correctionType,
      reference: row.originalReference || "",
      replacement: row.replacementReference || "",
      order: `#${row.orderId ?? row.saleId} ${productName(row.productKey, products)}`,
      reason: row.reason || "",
      actor: row.actorName || "",
    })),
    totals: { createdAt: count(corrections.length, "change") },
    notes: [legacy.length
      ? `${count(legacy.length, "order line")} still marked paid with no payment recorded. Reconcile each from its payment history.`
      : "No order line is marked paid without a recorded payment."],
  };
};

const BUILDERS = { sales: salesReport, payments: paymentsReport, outstanding: outstandingReport,
  credits: creditsReport, reconciliation: reconciliationReport };

// data: { sales, collections, products, credits, corrections } from the
// all-products read; options: { from, to, today, phones (Map id → phone) }.
export const buildWaterReport = (key, data = {}, { from = null, to = null, today, phones = null } = {}) => {
  const report = getWaterReport(key);
  if (!report) return null;
  const todayDay = toWaterBusinessDay(today || new Date().toISOString());
  const period = report.period ? { from, to } : { from: null, to: null };
  const built = BUILDERS[key](data, { ...period, today: todayDay, phones: report.phones ? phones : null });
  return {
    key, title: report.label, timeZone: WATER_TIME_ZONE, currency: "GHS",
    period: report.period ? { basis: report.period, from: period.from, to: period.to } : { basis: "As of today", asOf: todayDay },
    ...built,
  };
};

// CSV: amounts as GHS with two decimals, counts as numbers, dates as
// YYYY-MM-DD. Text that a spreadsheet could run as a formula is prefixed with '.
const csvCell = (value, type) => {
  if (value === null || value === undefined) return "";
  let text = type === "money" ? (Number(value) / 100).toFixed(2) : String(value);
  if (type === "text" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toWaterReportCsv = (report) => {
  const header = report.columns.map((column) => csvCell(column.type === "money" ? `${column.label} (GHS)` : column.label, "text"));
  const lines = [header.join(",")];
  for (const row of report.rows) lines.push(report.columns.map((column) => csvCell(row[column.key], column.type)).join(","));
  if (report.totals) {
    lines.push(report.columns.map((column, index) => csvCell(index === 0 && report.totals[column.key] === undefined ? "Total"
      : column.perProduct ? null : report.totals[column.key], index === 0 ? "text" : column.type)).join(","));
  }
  // The byte-order mark lets spreadsheet apps read names with accents.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
};
