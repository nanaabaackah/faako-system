/**
 * An amendment is a replacement quote for the same one-time scope, not a new
 * sale. Previously issued invoices and their settled payment projections stay
 * on their original version. Only the unbilled portion can be invoiced again.
 */
const cents = (value) => Math.round(Number(value ?? 0) * 100);
const major = (value) => value / 100;
const normalized = (value) => String(value || "").trim().toLowerCase();
const inactive = new Set(["VOID", "DECLINED", "QUOTATION"]);

/** Read all earlier accepted versions of this tenant-owned proposal. */
export async function loadEarlierAcceptedVersions(db, version, organizationId) {
  if (version.versionNumber <= 1) return [];
  return db.proposalVersion.findMany({
    where: {
      proposalId: version.proposalId,
      proposal: { organizationId },
      versionNumber: { lt: version.versionNumber },
      status: "ACCEPTED",
      approvalSnapshot: { is: { status: "ACCEPTED" } },
    },
    select: {
      id: true,
      currency: true,
      customerReference: true,
      customerEmail: true,
      customerName: true,
      billingSchedule: { select: { type: true, status: true } },
      invoices: {
        where: { organizationId },
        select: {
          id: true, invoiceNumber: true, currency: true, status: true,
          total: true, creditedAmount: true, paidAmount: true, archivedAt: true,
          billingScheduleItem: { select: { type: true } },
        },
      },
    },
  });
}

function sameCustomer(previous, current) {
  for (const field of ["customerReference", "customerEmail", "customerName"]) {
    const before = normalized(previous[field]);
    const after = normalized(current[field]);
    if (before || after) return Boolean(before && after && before === after);
  }
  return false;
}

export function calculateRevisionBilling(version, previousVersions, oneTimeTotal, schedule = []) {
  if (!previousVersions.length) return null;
  const gross = cents(oneTimeTotal);
  let billed = 0;
  let paid = 0;
  let reconciliationRequired = false;
  let identityMismatch = false;
  let recurringReviewRequired = false;
  const invoices = [];
  const seen = new Set();
  for (const previous of previousVersions) {
    if (!sameCustomer(previous, version) || previous.currency !== version.currency) {
      identityMismatch = true;
      continue;
    }
    if (previous.billingSchedule.some((entry) => entry.type === "RECURRING" && !["COMPLETED", "CANCELLED"].includes(entry.status))) {
      recurringReviewRequired = true;
    }
    for (const invoice of previous.invoices) {
      if (seen.has(invoice.id) || invoice.billingScheduleItem?.type === "RECURRING") continue;
      seen.add(invoice.id);
      const settled = cents(invoice.paidAmount);
      if (invoice.archivedAt || inactive.has(invoice.status)) {
        if (settled) reconciliationRequired = true;
        continue;
      }
      if (invoice.currency !== version.currency || !invoice.billingScheduleItem) {
        reconciliationRequired = true;
        continue;
      }
      // A credit note lowers what the invoice billed (e.g. a downward amendment).
      const total = cents(invoice.total) - cents(invoice.creditedAmount);
      if (!Number.isSafeInteger(total) || !Number.isSafeInteger(settled) || settled < 0 || settled > total) {
        reconciliationRequired = true;
        continue;
      }
      billed += total;
      paid += settled;
      invoices.push({ id: invoice.id, invoiceNumber: invoice.invoiceNumber, total: major(total), creditedAmount: major(cents(invoice.creditedAmount)), paidAmount: major(settled), balanceDue: major(total - settled) });
    }
  }
  // Existing unpaid invoices cannot be silently reduced or voided. A downward
  // amendment below issued charges requires a credit note on the earlier
  // invoice (POST /api/invoices/:id/credit-notes) before acceptance.
  if (billed > gross && billed > paid) reconciliationRequired = true;
  let coverage = billed;
  const adjustedSchedule = schedule.flatMap((entry) => {
    if (entry.type === "RECURRING") return [entry];
    const original = cents(entry.amount);
    const applied = Math.min(original, coverage);
    coverage -= applied;
    const remaining = original - applied;
    return remaining > 0 ? [{ ...entry, amount: major(remaining), percentage: gross > 0 ? Math.round(remaining * 10000 / gross) / 100 : null }] : [];
  });
  // Never expose prior customer's invoice data on a mismatched amendment.
  if (identityMismatch) return { currency: version.currency, identityMismatch: true, reconciliationRequired: true, billingSchedule: schedule };
  return {
    currency: version.currency,
    previousBilled: major(billed),
    previousPaid: major(paid),
    previousOutstanding: major(Math.max(billed - paid, 0)),
    balanceDue: major(Math.max(gross - paid, 0)),
    additionalInvoiceAmount: major(Math.max(gross - billed, 0)),
    creditDue: major(Math.max(paid - gross, 0)),
    reconciliationRequired,
    identityMismatch,
    recurringReviewRequired,
    invoices,
    billingSchedule: adjustedSchedule,
  };
}
