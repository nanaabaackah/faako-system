// Report verified payment movements by effective date, not the invoice's
// cumulative paid amount or last edit date. Opening balances have no proven
// payment date; include them only in the all-time view.
const within = (date, { start, end }) => date instanceof Date && Number.isFinite(date.getTime()) && date >= start && date <= end;
export const invoiceAccountingKey = entry => String(entry.organizationId ?? entry.organization?.id ?? "") + ":" + String(entry.invoiceNumber || "").trim();
export const isInvoiceLedgerProjection = (entry, ledgerKeys) =>
  ledgerKeys.has(invoiceAccountingKey(entry)) &&
  (entry.source === "INVOICE_PAYMENT" || entry.source === "PAYSTACK_STANDALONE" || /^invoice:\d+:payments?$/.test(entry.sourceRef || ""));

export const buildDatedInvoicePayments = (invoice, range) => {
  const rows = [];
  const prefix = "invoice:" + invoice.id;
  const name = "Invoice " + invoice.invoiceNumber;
  if (!invoice.paymentLedgerActivatedAt) {
    const amount = Number(invoice.paidAmount || 0);
    const date = invoice.paidAt || invoice.updatedAt || invoice.createdAt || invoice.issueDate;
    if (amount > 0 && within(date, range)) rows.push({
      id: "invoice-payment-" + invoice.id, sourceRef: prefix + ":payment",
      amount, date, label: name + " payment", detail: "Historical payment total; payment date may be estimated.",
    });
    return rows;
  }
  const opening = Number(invoice.legacyPaidAmount || 0);
  if (opening > 0 && range.start.getTime() === 0) rows.push({
    id: "invoice-opening-" + invoice.id, sourceRef: prefix + ":opening",
    amount: opening, date: invoice.paymentLedgerActivatedAt, label: name + " opening balance",
    detail: "Historical opening balance; original payment date is unverified.", isOpeningBalance: true,
  });
  for (const entry of invoice.paymentLedgerEntries || []) {
    const amount = Number(entry.signedAmount);
    if (entry.status !== "POSTED" || !Number.isFinite(amount) || !amount || !within(entry.effectiveAt, range)) continue;
    const label = entry.entryType === "PAYMENT" ? "payment" : entry.entryType === "REFUND" ? "refund" : entry.entryType === "REVERSAL" ? "reversal" : "adjustment";
    rows.push({
      id: "invoice-ledger-" + entry.id, sourceRef: prefix + ":ledger:" + entry.id,
      amount, date: entry.effectiveAt, label: name + " " + label,
    });
  }
  return rows;
};
