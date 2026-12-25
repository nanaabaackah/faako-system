import { PaystackGatewayError } from "./paystackGateway.js";
import { readPaystackFee } from "./paystackFees.js";

// Statuses from which a link no longer blocks new collection. Settlement still
// records a payment Paystack later verifies on such a link.
export const RETIRED_PAYSTACK_STATUSES = Object.freeze(["CANCELLED", "EXPIRED", "FAILED"]);

const isIntegerAmount = (value) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const normalizeIntentAmount = (value) => typeof value === "bigint" && value > 0n && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value;

/**
 * Validate an independently verified Paystack transaction against the immutable
 * payment intent snapshot. Never settle based on a redirect or webhook payload.
 */
export const validateVerifiedPaystackPayment = ({ intent, transaction }) => {
  if (!intent || !transaction) throw new PaystackGatewayError("Missing payment verification context", 400);
  if (intent.provider !== "PAYSTACK") throw new PaystackGatewayError("Unexpected payment provider", 409);
  // A cancelled, expired or failed link may still be paid at Paystack. Money
  // that Paystack verifies as collected is recorded, never discarded; the
  // ledger still refuses any posting that would overpay.
  if (typeof intent.reference !== "string" || intent.reference !== transaction.reference) throw new PaystackGatewayError("Payment reference mismatch", 409);
  if (transaction.status !== "success") return { settled: false, providerStatus: transaction.status || "unknown" };
  if (intent.currency !== "GHS" || transaction.currency !== "GHS") throw new PaystackGatewayError("Payment currency mismatch", 409);
  const intentAmount = normalizeIntentAmount(intent.amountPesewas);
  if (!isIntegerAmount(intentAmount) || !isIntegerAmount(transaction.amountPesewas) || intentAmount !== transaction.amountPesewas) {
    throw new PaystackGatewayError("Payment amount mismatch", 409);
  }
  if (!["INVOICE", "STANDALONE"].includes(intent.type)) throw new PaystackGatewayError("Unsupported payment request type", 409);
  if (intent.type === "INVOICE" && !intent.invoiceId) throw new PaystackGatewayError("Invoice payment missing invoice association", 409);
  if (intent.type === "STANDALONE" && !intent.standalonePaymentId) throw new PaystackGatewayError("Standalone payment missing association", 409);
  if (!intent.organizationId) throw new PaystackGatewayError("Payment request missing organization scope", 409);
  return {
    settled: true,
    reference: transaction.reference,
    amountPesewas: transaction.amountPesewas,
    feePesewas: readPaystackFee(transaction.feesPesewas, transaction.amountPesewas),
    currency: transaction.currency,
    organizationId: intent.organizationId,
    type: intent.type,
    invoiceId: intent.type === "INVOICE" ? intent.invoiceId : null,
    standalonePaymentId: intent.type === "STANDALONE" ? intent.standalonePaymentId : null,
  };
};

/** The existing ledger permits one full refund per original payment.
 * Partial refunds and chargebacks require a separate reconciliation model. */
export const validateVerifiedPaystackRefund = ({ intent, transaction, refund, refundId }) => {
  if (!intent || !["SETTLED", "REFUNDED", "NEEDS_REVIEW"].includes(intent.status) || intent.provider !== "PAYSTACK") throw new PaystackGatewayError("Only confirmed payments can be reconciled.", 409);
  if (!transaction || transaction.reference !== intent.reference || transaction.currency !== "GHS" || intent.currency !== "GHS" ||
      !Number.isSafeInteger(transaction.transactionId) || transaction.transactionId <= 0 ||
      transaction.amountPesewas !== normalizeIntentAmount(intent.amountPesewas)) throw new PaystackGatewayError("Refund transaction mismatch.", 409);
  if (!refund || refund.id !== refundId || refund.transactionId !== transaction.transactionId || refund.currency !== intent.currency) throw new PaystackGatewayError("Refund does not match the original payment.", 409);
  if (refund.status !== "processed") return { processed: false, providerStatus: refund.status || "unknown" };
  if (transaction.status !== "reversed") throw new PaystackGatewayError("Original payment reversal is not confirmed.", 409);
  if (!isIntegerAmount(refund.amountPesewas) || refund.amountPesewas !== transaction.amountPesewas) throw new PaystackGatewayError("Partial refunds require manual reconciliation.", 409);
  const processedAt = new Date(refund.processedAt || "");
  if (!Number.isFinite(processedAt.getTime())) throw new PaystackGatewayError("Refund confirmation date is missing.", 409);
  return { processed: true, amountPesewas: refund.amountPesewas, processedAt };
};
