// Product audit trail (RB-11). Describes what a product save changed and writes one
// audit entry for it, inside the caller's transaction. Cost amounts are never written:
// a cost change is recorded by field name only, because audit readers may not hold
// inventory:cost_view.
import { getEventHeader, getEventIpAddress, writeAuditLog } from "./auditLog.js";
import { INVENTORY_COST_FIELDS } from "./accessControl.js";

// Stored in cents; API rows return them divided by 100.
const MONEY_FIELDS = new Set(["price", ...INVENTORY_COST_FIELDS]);
// Whole-number columns that editors hold as text, such as "19" for a category id.
const NUMERIC_FIELDS = new Set(["sourceCategoryId", "attendantsNeeded", "reorderLevel", "reorderQuantity"]);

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
  if (NUMERIC_FIELDS.has(field)) {
    const number = Number(value);
    return Number.isFinite(number) ? number : String(value).trim();
  }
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

// Stale-edit check (RB-04). A save may send `expected: { field: value }` with the values
// the editor last loaded, in the API's units. Any field whose stored value differs means
// someone else changed it, so the save is refused instead of overwriting their change.
// Cost fields count only for users who can see costs; otherwise a guess could reveal one.
export const STALE_CHECK_FIELDS = [...AUDITED_PRODUCT_FIELDS, "vendorIds"];

export const parseExpectedValues = (payload = {}, { includeCost = false } = {}) => {
  if (!hasOwn(payload, "expected") || payload.expected === undefined || payload.expected === null) {
    return { expected: null, error: "" };
  }
  const { expected } = payload;
  if (typeof expected !== "object" || Array.isArray(expected)) {
    return { expected: null, error: "Expected values must be an object of field names." };
  }
  const unknown = Object.keys(expected).filter((field) => !STALE_CHECK_FIELDS.includes(field));
  if (unknown.length) {
    return { expected: null, error: `Expected values include unknown fields: ${unknown.join(", ")}.` };
  }
  const allowed = Object.fromEntries(
    Object.entries(expected).filter(([field]) => includeCost || !INVENTORY_COST_FIELDS.includes(field))
  );
  return { expected: allowed, error: "" };
};

const toApiValue = (field, value) => {
  const normalized = normalize(field, value);
  return MONEY_FIELDS.has(field) && normalized !== null ? normalized / 100 : normalized;
};

/**
 * Returns { fields, current }: the fields whose stored value differs from `expected`,
 * and their stored values in the API's units. Empty when nothing is stale.
 */
export const findStaleFields = (stored = {}, expected = {}, { vendorIds = [] } = {}) => {
  const fields = [];
  const current = {};
  for (const [field, value] of Object.entries(expected || {})) {
    if (field === "vendorIds") {
      const from = normalizeIds(vendorIds);
      if (from.join(",") !== normalizeIds(value).join(",")) {
        fields.push(field);
        current[field] = from;
      }
      continue;
    }
    if (normalize(field, stored?.[field]) !== normalize(field, value, { fromApiRow: true })) {
      fields.push(field);
      current[field] = toApiValue(field, stored?.[field]);
    }
  }
  return { fields, current };
};
