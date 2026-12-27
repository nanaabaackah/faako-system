// Public stock status (owner decision, 27 Dec 2026). The public catalogue API no longer
// sends stock counts or SKUs, only `stockStatus`: "in-stock" or "out-of-stock" for shop
// items and "check-date" for rentals (variants carry `inStock`). The static snapshot uses
// the same values in `availability`. Older API responses with counts still work, so the
// website can be released before or after the API.

export const PUBLIC_STOCK_STATUSES = Object.freeze(["in-stock", "out-of-stock", "check-date"]);

const asStatus = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  return PUBLIC_STOCK_STATUSES.includes(normalized) ? normalized : "";
};

const legacyCount = (item = {}) => {
  const raw = item?.quantity ?? item?.stock;
  if (raw === null || raw === undefined || raw === "") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
};

export const getPublicStockStatus = (item = {}) => {
  const explicit = asStatus(item?.stockStatus) || asStatus(item?.availability);
  if (explicit) return explicit;
  const count = legacyCount(item);
  if (count !== null) return count > 0 ? "in-stock" : "out-of-stock";
  return "in-stock";
};

export const isPublicItemInStock = (item = {}) => getPublicStockStatus(item) !== "out-of-stock";

export const isPublicVariantInStock = (variant = {}) => {
  if (typeof variant?.inStock === "boolean") return variant.inStock;
  const explicit = Number(variant?.availableQty);
  if (Number.isFinite(explicit)) return explicit > 0;
  if (variant?.stockQty !== undefined) {
    return Number(variant.stockQty || 0) - Number(variant.reservedQty || 0) > 0;
  }
  return true;
};

// For code that still works in units (sorting, the paused cart's limit): 1 when the item
// can be had, 0 when it can't. It is never a real count.
export const getPublicStockUnits = (item = {}) => (isPublicItemInStock(item) ? 1 : 0);
export const getPublicVariantUnits = (variant = {}) => (isPublicVariantInStock(variant) ? 1 : 0);
