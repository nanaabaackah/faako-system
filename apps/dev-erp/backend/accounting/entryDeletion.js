/**
 * Why a ledger entry must be archived instead of deleted, or null when it can
 * go. Paid and invoiced entries are financial history.
 */
export const getEntryDeletionBlocker = (entry) => {
  if (entry.source !== "MANUAL") return { status: 400, error: "Only manual entries can be deleted." };
  if (entry.status === "PAID" || entry.paidAt) {
    return { status: 409, error: "Paid entries cannot be deleted. Archive this entry instead." };
  }
  if (entry.invoiceNumber) {
    return { status: 409, error: "This entry has an invoice, so it cannot be deleted. Archive it instead." };
  }
  return null;
};
