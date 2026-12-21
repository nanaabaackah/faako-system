export const formatMoney = (amount, currency) =>
  `${currency} ${Number(amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Every currency on its own: amounts in different currencies are never added together. */
export const formatOutstanding = (balances = []) => {
  const owed = balances.filter(({ outstanding }) => outstanding > 0);
  return owed.length ? owed.map(({ outstanding, currency }) => formatMoney(outstanding, currency)).join(" + ") : "Nothing owed";
};

export const RECORD_TYPES = {
  project: { one: "Project", many: "Projects", to: ({ id }) => `/projects/${id}` },
  proposal: { one: "Proposal", many: "Proposals", to: ({ id }) => `/proposals/${id}/preview` },
  invoice: { one: "Invoice", many: "Invoices", to: ({ id }) => `/finance/invoices?invoiceId=${id}` },
  payment: { one: "Payment link", many: "Payment links", to: () => "/finance/payments" },
  appointment: { one: "Appointment", many: "Appointments", to: () => "/appointments" },
};
