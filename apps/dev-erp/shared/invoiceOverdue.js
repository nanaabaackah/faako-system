// One rule for "overdue", used by the badges, Invoicing and Accounting.
// Nothing marks invoices OVERDUE automatically, so the stored status alone
// misses invoices that simply passed their due date.
export const OPEN_INVOICE_STATUSES = Object.freeze(["SENT", "ACCEPTED", "OVERDUE", "PAID"]);
const DAY_MS = 86_400_000;

// A due date is a whole day, so the invoice is late only once that day is over.
export const isInvoiceOverdue = ({ status, dueDate, balanceDue }, now = new Date()) => {
  if (!OPEN_INVOICE_STATUSES.includes(status) || !(Number(balanceDue) > 0)) return false;
  if (status === "OVERDUE") return true;
  const due = dueDate ? new Date(dueDate).getTime() : NaN;
  return Number.isFinite(due) && due + DAY_MS <= now.getTime();
};
