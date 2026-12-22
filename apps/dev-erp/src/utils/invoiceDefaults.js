import { apiGet } from "../api/client";
import { buildInvoiceNotes } from "./invoiceNotes";

/** The organisation's business details and invoice defaults. */
export const loadInvoiceProfile = async (organizationId) => {
  const query = organizationId ? `?${new URLSearchParams({ organizationId: String(organizationId) })}` : "";
  const { profile } = await apiGet(`/api/invoice-defaults${query}`, { fallbackMessage: "Unable to load invoice defaults" });
  return profile ?? {};
};

const daysFromToday = (days) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};

export const buildInvoiceDefaults = (profile) => ({
  currency: profile?.defaultCurrency || "CAD",
  dueDate: daysFromToday(profile?.paymentTermsDays ?? 14),
  taxRate: String(profile?.defaultTaxRate ?? 0),
  notes: profile?.invoiceNotes || buildInvoiceNotes(),
});

/** Replace only the fields the user has not changed since the last defaults. */
export const applyInvoiceDefaults = (form, previous, next) => ({
  ...form,
  ...Object.fromEntries(Object.entries(next).filter(([field]) => form[field] === previous[field])),
});

/** Contact and registration lines for an invoice, without the business name. */
export const senderLines = (sender) => [
  [sender?.email, sender?.phone].filter(Boolean).join(" · "),
  sender?.address,
  [sender?.registrationNumber && `Registration no. ${sender.registrationNumber}`, sender?.taxNumber && `Tax no. ${sender.taxNumber}`].filter(Boolean).join(" · "),
].filter(Boolean);
