// Product audit trail (RB-11). Describes what a product save changed and writes one
// audit entry for it, inside the caller's transaction. Cost amounts are never written:
// a cost change is recorded by field name only, because audit readers may not hold
// inventory:cost_view.
import { getEventHeader, getEventIpAddress, writeAuditLog } from "./auditLog.js";
import { INVENTORY_COST_FIELDS } from "./accessControl.js";

// Stored in cents; API rows return them divided by 100.
const MONEY_FIELDS = new Set(["price", ...INVENTORY_COST_FIELDS]);

export const AUDITED_PRODUCT_FIELDS = [
  "name",
  "description",
  "barcode",
  "itemType",
  "sourceCategoryId",
  "specificCategory",
  "price",
  "currency",
  "rate",
  "age",
  "attendantsNeeded",
  "imageUrl",
  "reorderLevel",
  "reorderQuantity",
  "showOnWebsite",
  "unit",
  "ownership",
  ...INVENTORY_COST_FIELDS,
];

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);

const normalize = (field, value, { fromApiRow = false } = {}) => {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  if (MONEY_FIELDS.has(field)) {
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    return fromApiRow ? Math.round(number * 100) : Math.round(number);
  }
  if (field === "showOnWebsite") return value === true;
  if (typeof value === "number" || typeof value === "bigint") return Number(value);
  if (typeof value === "string") return value.trim();
  return value;
};

const normalizeIds = (ids) =>
  [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((id) => Number.isInteger(id) && id > 0))]
    .sort((a, b) => a - b);

/**
 * Compare a stored product row (money in cents) with the row a save returned (money in
 * currency units). Only fields present in `after` are compared.
 * Returns { changes: { field: { from, to } }, costFieldsChanged: [field] }.
 */
export const describeProductChanges = (before = {}, after = {}, { vendorIds } = {}) => {
  const changes = {};
  const costFieldsChanged = [];
  for (const field of AUDITED_PRODUCT_FIELDS) {
    if (!hasOwn(after, field)) continue;
    const from = normalize(field, before?.[field]);
    const to = normalize(field, after[field], { fromApiRow: true });
    if (from === to) continue;
    if (INVENTORY_COST_FIELDS.includes(field)) {
      // A blank cost from a user without cost access keeps the stored value.
      if (to === null) continue;
      costFieldsChanged.push(field);
      continue;
    }
    changes[field] = { from, to };
  }
  if (vendorIds) {
    const from = normalizeIds(vendorIds.from);
    const to = normalizeIds(vendorIds.to);
    if (from.join(",") !== to.join(",")) changes.vendorIds = { from, to };
  }
  return { changes, costFieldsChanged };
};

export const hasProductChanges = ({ changes, costFieldsChanged }) =>
  Object.keys(changes).length > 0 || costFieldsChanged.length > 0;

const formatMoney = (cents) => (cents === null ? "none" : (cents / 100).toFixed(2));

export const summarizeProductAudit = (action, product = {}, { changes = {}, costFieldsChanged = [] } = {}) => {
  const label = [product.name, product.sku ? `(${product.sku})` : ""].filter(Boolean).join(" ") || `item #${product.id}`;
  switch (action) {
    case "PRODUCT_CREATED":
      return `Created ${label}.`;
    case "PRODUCT_ARCHIVED":
      return `Archived ${label}.`;
    case "PRODUCT_RESTORED":
      return `Restored ${label}.`;
    case "PRODUCT_DELETED":
      return `Deleted ${label}.`;
    default: {
      const parts = [];
      if (changes.price) parts.push(`price ${formatMoney(changes.price.from)} → ${formatMoney(changes.price.to)}`);
      if (changes.showOnWebsite) parts.push(changes.showOnWebsite.to ? "shown on website" : "hidden from website");
      const others = Object.keys(changes).filter((field) => field !== "price" && field !== "showOnWebsite");
      if (others.length) parts.push(others.join(", "));
      if (costFieldsChanged.length) parts.push("cost prices");
      return `Updated ${label}${parts.length ? `: ${parts.join("; ")}` : ""}.`;
    }
  }
};

export const writeProductAudit = async (
  client,
  { event, user, organizationId, action, product, diff, metadata = {} }
) =>
  writeAuditLog(client, {
    userId: user?.id,
    organizationId,
    action,
    targetType: "product",
    targetId: String(product?.id ?? ""),
    source: "api",
    category: "inventory",
    severity: action === "PRODUCT_DELETED" ? "warning" : "info",
    status: "ok",
    summary: summarizeProductAudit(action, product, diff),
    actorLabel: user?.fullName || user?.email || null,
    requestId: getEventHeader(event, "x-request-id"),
    ipAddress: getEventIpAddress(event),
    metadata: {
      sku: product?.sku || undefined,
      ...(diff ? { changes: diff.changes, costFieldsChanged: diff.costFieldsChanged } : {}),
      ...metadata,
    },
  });
