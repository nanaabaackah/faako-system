// Stock editor save rules (R4.3a). Pure helpers so the autosave and stale-edit
// behaviour can be tested without rendering the Stock page.

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);

export const STOCK_COST_FIELDS = ["purchasePriceGbp", "purchasePriceGhs", "purchasePriceCad", "saleValue"];

// Fields the editor sends whose loaded value is the stored value. imageUrl is left out
// because the list returns a fallback image for items without one, and itemType because
// the editor derives it from the variants.
const EXPECTED_FIELDS = [
  "name",
  "description",
  "barcode",
  "sourceCategoryId",
  "specificCategory",
  "price",
  "currency",
  "rate",
  "age",
  "attendantsNeeded",
  "reorderLevel",
  "reorderQuantity",
  "showOnWebsite",
  "unit",
  "ownership",
];

export const STOCK_FIELD_LABELS = {
  name: "name",
  description: "description",
  barcode: "barcode",
  sourceCategoryId: "product",
  specificCategory: "category",
  price: "price",
  currency: "currency",
  rate: "rate",
  age: "age",
  attendantsNeeded: "attendants",
  reorderLevel: "reorder level",
  reorderQuantity: "reorder quantity",
  showOnWebsite: "show on website",
  unit: "unit",
  ownership: "ownership",
  vendorIds: "suppliers",
  purchasePriceGbp: "purchase price (GBP)",
  purchasePriceGhs: "purchase price (GHS)",
  purchasePriceCad: "purchase price (CAD)",
  saleValue: "sales value",
};

/**
 * The values the editor loaded, sent as `expected` so the API refuses the save if
 * someone else has changed the item since (RB-04). Costs only for users who see them.
 */
export const buildExpectedValues = (item, { canViewCost = false, vendorIds } = {}) => {
  if (!item) return undefined;
  const expected = {};
  for (const field of EXPECTED_FIELDS) {
    if (hasOwn(item, field)) expected[field] = item[field] ?? null;
  }
  if (canViewCost) {
    for (const field of STOCK_COST_FIELDS) {
      if (hasOwn(item, field)) expected[field] = item[field] ?? null;
    }
  }
  if (Array.isArray(vendorIds)) {
    expected.vendorIds = vendorIds.map(Number).filter((id) => Number.isInteger(id) && id > 0);
  }
  return expected;
};

/**
 * Autosave runs once per distinct form. A form that just failed (or conflicted) is not
 * retried until the user changes it again, which stops the endless 1.2s retry (RB-04).
 */
export const shouldScheduleAutosave = ({ signature, baseline, failedSignature }) =>
  Boolean(signature) && Boolean(baseline) && signature !== baseline && signature !== failedSignature;

export const isStaleEditResponse = (status, payload) =>
  status === 409 && payload?.code === "STALE_EDIT";

export const describeStaleFields = (fields = []) => {
  const labels = [...new Set(fields.map((field) => STOCK_FIELD_LABELS[field] || field))];
  if (labels.length <= 1) return labels.join("");
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
};

// Form keys that travel together: a product choice carries its code and name.
const FORM_FIELD_GROUPS = {
  sourceCategoryId: ["sourceCategoryId", "sourceCategoryCode", "sourceCategoryName"],
};

const EDITABLE_FORM_FIELDS = [
  ...EXPECTED_FIELDS,
  ...STOCK_COST_FIELDS,
  "imageUrl",
  "itemType",
  "vendorIds",
];

const sameValue = (a, b) => JSON.stringify(a ?? "") === JSON.stringify(b ?? "");

/**
 * After a conflict, start from the latest saved form and re-apply the user's own edits,
 * except on the fields someone else changed: those show the other person's values.
 * Returns { form, kept: [field] } where kept lists the user's edits that were re-applied.
 */
export const mergeOwnEdits = ({ latestForm, loadedForm, editedForm, conflictFields = [] }) => {
  if (!latestForm) return { form: latestForm, kept: [] };
  const form = { ...latestForm };
  const kept = [];
  for (const field of EDITABLE_FORM_FIELDS) {
    if (conflictFields.includes(field)) continue;
    if (sameValue(editedForm?.[field], loadedForm?.[field])) continue;
    for (const key of FORM_FIELD_GROUPS[field] || [field]) {
      if (hasOwn(editedForm, key)) form[key] = editedForm[key];
    }
    kept.push(field);
  }
  return { form, kept };
};
