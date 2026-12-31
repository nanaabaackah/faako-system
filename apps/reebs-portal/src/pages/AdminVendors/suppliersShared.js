// Supplier form helpers. Plain functions with no imports, so node --test can load them.

export const EMPTY_SUPPLIER_FORM = Object.freeze({
  name: "",
  contactName: "",
  email: "",
  phone: "",
  address: "",
  leadTimeDays: "",
  suppliedItemsText: "",
  notes: "",
  bankName: "",
  bankAccount: "",
  mobileMoneyNumber: "",
});

// Bank and Mobile Money details (D3): masked by the API until revealed, so an edit
// sends them only after a reveal, never the masked text.
export const PAYMENT_FIELDS = Object.freeze(["bankName", "bankAccount", "mobileMoneyNumber"]);

export const STATUS_OPTIONS = Object.freeze([
  { key: "active", label: "Active suppliers" },
  { key: "archived", label: "Archived" },
]);

export const MOBILE_VIEW_QUERY = "(max-width: 720px)";

export const parseSuppliedItemsText = (value) => {
  const seen = new Set();
  return String(value || "")
    .split(/\r?\n|,/)
    .map((entry) => entry.trim())
    .filter((entry) => {
      const key = entry.toLowerCase();
      if (!entry || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

export const toSupplierForm = (supplier = {}, payment = null) => ({
  ...EMPTY_SUPPLIER_FORM,
  name: supplier.name || "",
  contactName: supplier.contactName || "",
  email: supplier.email || "",
  phone: supplier.phone || "",
  address: supplier.address || "",
  leadTimeDays: supplier.leadTimeDays ?? "",
  suppliedItemsText: Array.isArray(supplier.suppliedItems) ? supplier.suppliedItems.join("\n") : "",
  notes: supplier.notes || "",
  bankName: payment?.bankName || "",
  bankAccount: payment?.bankAccount || "",
  mobileMoneyNumber: payment?.mobileMoneyNumber || "",
});

export const toSupplierPayload = (form) => ({
  name: form.name.trim(),
  contactName: form.contactName.trim(),
  email: form.email.trim(),
  phone: form.phone.trim(),
  address: form.address.trim(),
  leadTimeDays: String(form.leadTimeDays ?? "").trim() === "" ? null : Number(form.leadTimeDays),
  suppliedItems: parseSuppliedItemsText(form.suppliedItemsText),
  notes: form.notes.trim(),
  bankName: form.bankName.trim(),
  bankAccount: form.bankAccount.trim(),
  mobileMoneyNumber: form.mobileMoneyNumber.trim(),
});

// An edit sends only what changed (SU-03), and payment fields only once revealed.
export const changedSupplierFields = (form, baseline, { includePayment = false } = {}) => {
  const next = toSupplierPayload(form);
  const previous = toSupplierPayload(baseline);
  return Object.fromEntries(
    Object.entries(next).filter(([field, value]) =>
      (includePayment || !PAYMENT_FIELDS.includes(field))
      && JSON.stringify(value) !== JSON.stringify(previous[field])
    )
  );
};

export const formatLeadTime = (value) => {
  if (value === null || value === undefined || value === "") return "Not set";
  const days = Number(value);
  if (!Number.isFinite(days)) return "Not set";
  return `${days} day${days === 1 ? "" : "s"}`;
};

export const formatDate = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};
