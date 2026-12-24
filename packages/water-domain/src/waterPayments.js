// Water's ledger uses stable keys, not the shared Payments display labels.
export const normalizeWaterPaymentMethod = (value) => {
  const method = String(value || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (["momo", "mobilemoney"].includes(method)) return "momo";
  if (["credit", "paylater"].includes(method)) return "credit";
  return "cash";
};

// Choosing MoMo is not evidence of a collection. Explicitly confirmed manual
// payment and verified callbacks can subsequently mark it paid.
export const defaultNewWaterPaymentStatus = (method) => {
  const normalized = normalizeWaterPaymentMethod(method);
  return normalized === "momo" ? "pending" : normalized === "credit" ? "unpaid" : "paid";
};

export const getWaterCollectedCents = (sale = {}) => {
  if (sale.amountPaidCents !== null && sale.amountPaidCents !== undefined) {
    const amount = Number(sale.amountPaidCents);
    return Number.isSafeInteger(amount) && amount >= 0 ? amount : 0;
  }
  return String(sale.paymentStatus || "").trim().toLowerCase() === "paid"
    ? Math.max(0, Number(sale.totalAmount) || 0) : 0;
};

export const getWaterBalanceDueCents = (sale = {}) =>
  Math.max(0, (Number(sale.totalAmount) || 0) - getWaterCollectedCents(sale));

export const MAX_WATER_RECEIPT_ALLOCATIONS = 20;

// Fills the chosen order lines in the order given (callers list oldest first),
// each up to its balance. Amounts are integer pesewas; anything left over is
// returned as remainder, which the API keeps only as consented customer credit.
export const allocateWaterReceipt = (amountCents, lines = []) => {
  let remaining = Math.max(0, Math.round(Number(amountCents) || 0));
  const allocations = [];
  for (const line of lines) {
    const balance = Math.max(0, Math.round(Number(line?.balanceDueCents) || 0));
    const amount = Math.min(remaining, balance);
    if (amount > 0) allocations.push({ saleId: Number(line.id), amountCents: amount });
    remaining -= amount;
  }
  return { allocations, remainderCents: remaining };
};

// Credit terms (D5). New pay-later orders are due this many days after the
// order date; the terms become a Water setting in Settings. Other payment
// methods have no due date.
export const WATER_DEFAULT_CREDIT_TERMS_DAYS = 14;

const toDayKey = (value) => {
  const text = String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const time = new Date(text).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null;
};

// The due date is a calendar day (YYYY-MM-DD) taken from the order's date in UTC
// (Ghana time), or null when the order is not pay-later.
export const resolveWaterDueDate = (orderDate, paymentMethod, termsDays = WATER_DEFAULT_CREDIT_TERMS_DAYS) => {
  if (normalizeWaterPaymentMethod(paymentMethod) !== "credit") return null;
  const day = toDayKey(orderDate);
  const terms = Math.round(Number(termsDays));
  if (!day || !Number.isFinite(terms) || terms < 0) return null;
  const due = new Date(`${day}T00:00:00Z`);
  due.setUTCDate(due.getUTCDate() + terms);
  return due.toISOString().slice(0, 10);
};

// An order is overdue only when it has a due date (legacy orders have none, D5),
// still owes money, and the due day has passed.
export const isWaterOrderOverdue = (order, today = new Date()) => {
  const due = toDayKey(order?.dueDate);
  const todayKey = toDayKey(today instanceof Date ? today.toISOString() : today);
  return Boolean(due && todayKey && Number(order?.balanceDueCents) > 0 && due < todayKey);
};
