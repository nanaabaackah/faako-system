// While a Paystack link awaits payment, the client can still pay it. Any
// change that would let the same money be collected twice, or leave a
// successful charge with nowhere to post, must wait until the link is
// verified or cancelled.

export const PAYMENT_LINK_PENDING = "PAYMENT_LINK_PENDING";
export const PAYMENT_REVIEW_PENDING = "PAYMENT_REVIEW_PENDING";

// Invoice statuses in which a pending link can still be settled.
const LINK_COLLECTIBLE_STATUSES = new Set(["SENT", "ACCEPTED", "OVERDUE"]);

export class PendingPaymentLinkError extends Error {
  constructor(action, code = PAYMENT_LINK_PENDING) {
    super(code === PAYMENT_REVIEW_PENDING
      ? `Resolve the Paystack payment awaiting review before you ${action}.`
      : `Verify or cancel the outstanding Paystack payment link before you ${action}.`);
    this.name = "PendingPaymentLinkError";
    this.status = 409;
    this.code = code;
  }
}

export const pendingLinkWhere = { devErpPaystackIntents: { none: { status: "PENDING" } } };

export const findPendingPaystackLink = (client, { invoiceId, organizationId }) => client.devErpPaystackPaymentIntent.findFirst({
  where: { invoiceId, organizationId, status: "PENDING" },
  select: { id: true, reference: true },
});

/**
 * Reject when a pending link exists, or, for payment postings, when a verified
 * Paystack payment is awaiting review: posting another payment first could
 * double-count the same money.
 */
export const assertNoPendingPaystackLink = async (client, { invoiceId, organizationId, action, includeReview = false }) => {
  const statuses = includeReview ? ["PENDING", "NEEDS_REVIEW"] : ["PENDING"];
  const blocking = await client.devErpPaystackPaymentIntent.findFirst({
    where: { invoiceId, organizationId, status: { in: statuses } },
    select: { status: true },
    orderBy: { id: "asc" },
  });
  if (blocking) throw new PendingPaymentLinkError(action, blocking.status === "NEEDS_REVIEW" ? PAYMENT_REVIEW_PENDING : PAYMENT_LINK_PENDING);
};

const cents = (value) => Math.round(Number(value ?? 0) * 100);

/**
 * True when an invoice edit would change what a pending link collects or where
 * it posts. The edit form always sends every field, so compare effective values
 * rather than the presence of a field.
 */
export const invoiceEditAffectsPendingLink = ({ invoice, next }) => (
  cents(next.total) !== cents(invoice.total) ||
  next.currency !== invoice.currency ||
  next.organizationId !== invoice.organizationId ||
  (next.status !== invoice.status && !LINK_COLLECTIBLE_STATUSES.has(next.status))
);
