const toFiniteNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const getQuantity = (item) =>
  toFiniteNumber(item?.quantity ?? item?.stock, 0);

export const getReorderLevel = (item) =>
  toFiniteNumber(item?.reorderLevel ?? item?.reorder_level ?? item?.reorderlevel, 2);

export const getReorderQuantity = (item) =>
  toFiniteNumber(item?.reorderQuantity ?? item?.reorder_quantity ?? item?.reorderquantity, 0);

export const getItemType = (item) =>
  String(item?.itemType || item?.inventoryItemType || "STANDARD").trim().toUpperCase() || "STANDARD";

export const isVariantParentItem = (item) => getItemType(item) === "VARIANT_PARENT";

export const getItemVariants = (item) => (Array.isArray(item?.variants) ? item.variants : []);

export const getVariantAvailableQty = (variant) =>
  Number.isFinite(Number(variant?.availableQty))
    ? Math.max(0, Number(variant.availableQty))
    : Math.max(0, Number(variant?.stockQty ?? 0) - Number(variant?.reservedQty ?? 0));

export const isInactiveVariant = (variant) =>
  String(variant?.status || "active").trim().toLowerCase() === "inactive";

export const getVariantParentStock = (variants) =>
  (Array.isArray(variants) ? variants : []).reduce((sum, variant) => {
    if (isInactiveVariant(variant)) return sum;
    return sum + Math.max(0, Number(variant?.stockQty) || 0);
  }, 0);

export const getReservedQuantity = (item) =>
  Math.max(0, toFiniteNumber(item?.reservedQuantity, 0));

export const getInUseQuantity = (item) =>
  Math.max(0, toFiniteNumber(item?.inUseQuantity, 0));

export const getAvailableQuantity = (item) => {
  if (String(item?.availabilityMode || "").toUpperCase() === "DATE_BASED") return null;
  if (item?.availableQuantity != null) {
    return Math.max(0, toFiniteNumber(item.availableQuantity, 0));
  }
  return Math.max(0, getQuantity(item) - getReservedQuantity(item));
};

export const getStockStatus = (item) => {
  const explicit = String(item?.stockStatus || "").trim().toLowerCase();
  if (explicit) return explicit;
  if (item?.status === false) return "inactive";
  const quantity = getQuantity(item);
  if (quantity <= 0) return "out_of_stock";
  if (quantity <= getReorderLevel(item)) return "low_stock";
  return "available";
};

export const isLowStockItem = (item, quantityOverride) => {
  if (String(item?.sourceCategoryCode || "").trim().toUpperCase() === "RENTAL") return false;
  const quantity = quantityOverride == null ? getQuantity(item) : toFiniteNumber(quantityOverride, 0);
  return quantity > 0 && quantity <= getReorderLevel(item);
};

export const formatStockStatus = (status) => {
  switch (String(status || "").toLowerCase()) {
    case "out_of_stock": return "Out of stock";
    case "low_stock": return "Low stock";
    case "maintenance": return "Maintenance";
    case "inactive": return "Inactive";
    default: return "Available";
  }
};

// Title-cases a name for display: a letter is capitalised at the start of a
// word (after a space, hyphen, slash or opening bracket), never after an
// apostrophe, so "men's socks" reads "Men's Socks", not "Men'S Socks" (UI-04).
// Letters already in capitals stay as typed (SKU, XL).
export const capitalizeWords = (value) =>
  String(value || "")
    .replace(/(^|[\s\-/(])([a-z])/g, (_match, before, letter) => `${before}${letter.toUpperCase()}`)
    .trim();

export const formatInventoryItemName = (name, fallback = "Untitled") => capitalizeWords(name || "") || fallback;

// Reason codes as words for the item history; unknown codes read as a plain
// adjustment instead of a raw code such as "RECEIVE" (UI-05).
const STOCK_MOVEMENT_REASON_LABELS = Object.freeze({
  RECEIVE: "Received",
  REMOVE: "Removed",
  RETURN: "Returned",
  CORRECTION: "Correction",
  CAPACITY_CORRECTION: "Capacity change",
  DAMAGE: "Damaged",
  LOSS: "Lost",
  DISPOSAL: "Disposed of",
});

export const formatStockMovementReason = (code) =>
  STOCK_MOVEMENT_REASON_LABELS[String(code || "").trim().toUpperCase()] || "Inventory adjustment";

// Stock renders these for every visible row on every render, so the Intl
// formatters are built once instead of per call (PERF-02). Output matches
// toLocaleString/toLocaleDateString with the same locale and options.
const DATE_TIME_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const MONTH_FORMAT = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const moneyFormats = new Map();

const toValidDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const formatDateTime = (value) => {
  const date = toValidDate(value);
  return date ? DATE_TIME_FORMAT.format(date) : "-";
};

export const formatDate = (value) => {
  const date = toValidDate(value);
  return date ? DATE_FORMAT.format(date) : "-";
};

export const formatStockActivityMonth = (value) => {
  const [year, month] = String(value || "").split("-");
  const parsedYear = Number(year);
  const parsedMonth = Number(month);
  if (!Number.isFinite(parsedYear) || !Number.isFinite(parsedMonth) || parsedMonth < 1 || parsedMonth > 12) {
    return value || "-";
  }
  return MONTH_FORMAT.format(new Date(Date.UTC(parsedYear, parsedMonth - 1, 1)));
};

export const formatMoney = (value, currency = "GHS") => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "-";
  try {
    let format = moneyFormats.get(currency);
    if (!format) {
      format = new Intl.NumberFormat("en-GH", { style: "currency", currency, maximumFractionDigits: 2 });
      moneyFormats.set(currency, format);
    }
    return format.format(numeric);
  } catch {
    return `${currency} ${numeric.toFixed(2)}`;
  }
};

// Staff edits go to an owner or admin for approval, so they are sent with
// "Send for approval", never autosaved: an autosave per pause made one edit
// into several pending requests (UI-19).
export const formatDetailAutosaveStatus = (status, savedAt, { needsApproval = false } = {}) => {
  if (needsApproval) {
    if (status === "saving" || status === "manual-saving") return "Sending...";
    if (status === "saved") return `Sent for approval${savedAt ? ` ${formatDateTime(savedAt)}` : ""}`;
    if (status === "error") return "Not sent";
    if (status === "conflict") return "Changed by someone else";
    return "";
  }
  switch (status) {
    case "saving":
    case "manual-saving":
      return "Saving...";
    case "pending":
      return "Autosave pending";
    case "saved":
      return `Saved${savedAt ? ` ${formatDateTime(savedAt)}` : ""}`;
    case "error":
      return "Not saved";
    case "conflict":
      return "Changed by someone else";
    default:
      return "Autosave on";
  }
};
