// Only an unused draft may be deleted. Anything issued, paid, linked to a
// proposal or carried into accounting is a financial record: archive or void
// it instead, so numbering, receipts and audit history stay intact.

const block = (code, error) => ({ code, error });
const nonZero = (value) => value !== null && value !== undefined && Number(value) !== 0;

export const findInvoiceDeletionBlocker = async (client, invoice) => {
  if (invoice.status !== "DRAFT") {
    return block("INVOICE_NOT_DRAFT", "Only draft invoices can be deleted. Archive or void this invoice instead.");
  }
  if (invoice.proposalVersionId || invoice.billingScheduleItemId || invoice.generationKey) {
    return block("PROPOSAL_LINKED", "This invoice was generated from a proposal and cannot be deleted. Archive it instead.");
  }
  if (nonZero(invoice.paidAmount) || nonZero(invoice.legacyPaidAmount) || invoice.paymentLedgerActivatedAt) {
    return block("PAYMENT_HISTORY_EXISTS", "This invoice has payment history and cannot be deleted. Archive it instead.");
  }
  if (nonZero(invoice.creditedAmount)) {
    return block("CREDIT_NOTES_EXIST", "This invoice has credit notes and cannot be deleted. Archive it instead.");
  }
  const scope = { invoiceId: invoice.id, organizationId: invoice.organizationId };
  const [payments, ledgerEntries, claims, paystackLinks, accountingEntries] = await Promise.all([
    client.invoicePayment.count({ where: scope }),
    client.invoicePaymentLedgerEntry.count({ where: scope }),
    client.paymentIdempotencyClaim.count({ where: scope }),
    client.devErpPaystackPaymentIntent.count({ where: scope }),
    client.accountingEntry.count({ where: { organizationId: invoice.organizationId, invoiceNumber: invoice.invoiceNumber } }),
  ]);
  if (payments || ledgerEntries || claims || paystackLinks) {
    return block("PAYMENT_HISTORY_EXISTS", "This invoice has payment history and cannot be deleted. Archive it instead.");
  }
  if (accountingEntries) {
    return block("ACCOUNTING_HISTORY_EXISTS", "This invoice has accounting entries and cannot be deleted. Archive it instead.");
  }
  return null;
};

// Snapshot for the audit trail: enough to identify what was removed, without
// client contact details.
export const invoiceDeletionSnapshot = (invoice, lineItemCount) => ({
  invoiceNumber: invoice.invoiceNumber,
  status: invoice.status,
  currency: invoice.currency,
  total: String(invoice.total),
  issueDate: invoice.issueDate instanceof Date ? invoice.issueDate.toISOString().slice(0, 10) : invoice.issueDate ?? null,
  lineItemCount,
});

/**
 * Delete an unused draft under the invoice row lock, so a payment, link or
 * status change committed concurrently is seen before anything is removed.
 */
export const deleteDraftInvoice = async ({ prisma, invoiceId, organizationId }) => prisma.$transaction(async (tx) => {
  await tx.$queryRawUnsafe('SELECT "id" FROM "Invoice" WHERE "id" = $1 AND "organizationId" = $2 FOR UPDATE', invoiceId, organizationId);
  const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, organizationId } });
  if (!invoice) return { status: 404, body: { error: "Invoice not found." } };
  const blocker = await findInvoiceDeletionBlocker(tx, invoice);
  if (blocker) return { status: 409, body: blocker };
  const { count: lineItemCount } = await tx.invoiceLineItem.deleteMany({ where: { invoiceId: invoice.id } });
  await tx.invoice.delete({ where: { id: invoice.id } });
  return { status: 200, invoice, snapshot: invoiceDeletionSnapshot(invoice, lineItemCount) };
});
