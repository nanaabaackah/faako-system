// Invoice edit audit: before/after values for financial fields, and only the
// names of changed client-contact and free-text fields (no personal data).

const FINANCIAL_FIELDS = ["invoiceNumber", "organizationId", "status", "currency", "issueDate", "dueDate", "paidAt", "subtotal", "taxRate", "taxAmount", "discount", "total"];
const PRIVATE_FIELDS = ["clientName", "clientEmail", "clientAddress", "notes"];
const DATE_ONLY_FIELDS = new Set(["issueDate", "dueDate"]);
const AMOUNT_FIELDS = new Set(["subtotal", "taxRate", "taxAmount", "discount", "total"]);

const normalize = (field, value) => {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return DATE_ONLY_FIELDS.has(field) ? value.toISOString().slice(0, 10) : value.toISOString();
  if (AMOUNT_FIELDS.has(field)) return Number(value).toFixed(2);
  return typeof value === "object" && typeof value.toString === "function" ? value.toString() : value;
};

const lineItemKey = (items = []) => JSON.stringify(items.map((item) => [
  String(item.description ?? ""), Number(item.quantity ?? 0).toFixed(2), Number(item.unitPrice ?? 0).toFixed(2),
]));

export const describeInvoiceChanges = (before, after) => {
  const changes = {};
  for (const field of FINANCIAL_FIELDS) {
    const from = normalize(field, before[field]);
    const to = normalize(field, after[field]);
    if (from !== to) changes[field] = { from, to };
  }
  const privateFieldsChanged = PRIVATE_FIELDS.filter((field) => normalize(field, before[field]) !== normalize(field, after[field]));
  const lineItemsChanged = Array.isArray(before.lineItems) && Array.isArray(after.lineItems) && lineItemKey(before.lineItems) !== lineItemKey(after.lineItems);
  if (lineItemsChanged) changes.lineItems = { fromCount: before.lineItems.length, toCount: after.lineItems.length };
  return { changes, privateFieldsChanged, changed: Object.keys(changes).length > 0 || privateFieldsChanged.length > 0 };
};

export const buildInvoiceUpdateAuditEvent = ({ before, after, actor, requestId, ipAddress, source = "staff" }) => {
  const { changes, privateFieldsChanged, changed } = describeInvoiceChanges(before, after);
  if (!changed) return null;
  const statusChange = changes.status;
  const voided = statusChange?.to === "VOID";
  return {
    userId: actor?.userId ?? null,
    organizationId: after.organizationId,
    action: statusChange ? "INVOICE_STATUS_CHANGED" : "INVOICE_UPDATED",
    targetType: "invoice",
    targetId: String(after.id),
    source: "api",
    category: "financial",
    severity: voided || changes.total || changes.currency || changes.organizationId ? "warning" : "info",
    status: "ok",
    summary: statusChange
      ? `Changed invoice ${after.invoiceNumber} from ${statusChange.from} to ${statusChange.to}.`
      : `Updated invoice ${after.invoiceNumber}.`,
    actorLabel: actor?.fullName || actor?.email || null,
    requestId: requestId || "",
    ipAddress: ipAddress ?? null,
    metadata: { invoiceNumber: after.invoiceNumber, via: source, changes, privateFieldsChanged },
  };
};
