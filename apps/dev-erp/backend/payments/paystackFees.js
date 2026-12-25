// Paystack deducts its fee from the payout, so the client pays the full amount and
// the business receives less. Each settled payment records that fee once as a paid
// expense, so Finance matches what reaches the bank.

export const PAYSTACK_FEE_SOURCE = "PAYSTACK_FEE";

export const paystackFeeSourceRef = (reference) => `paystack-fee:${reference}`;

/** The fee Paystack reported, in pesewas, or null when it is missing or implausible. */
export const readPaystackFee = (fees, amountPesewas) =>
  Number.isSafeInteger(fees) && fees > 0 && Number.isSafeInteger(amountPesewas) && fees < amountPesewas ? fees : null;

const cedisFromPesewas = (pesewas) => `${Math.floor(pesewas / 100)}.${String(pesewas % 100).padStart(2, "0")}`;

/**
 * Record the fee for one settled Paystack payment inside the caller's settlement
 * transaction. Safe to call again: an existing fee entry is returned unchanged.
 */
export const recordPaystackFee = async (tx, { organizationId, reference, feePesewas, paidAt, invoiceNumber = null, description }) => {
  if (!Number.isSafeInteger(feePesewas) || feePesewas <= 0) return null;
  const sourceRef = paystackFeeSourceRef(reference);
  const existing = await tx.accountingEntry.findFirst({ where: { organizationId, source: PAYSTACK_FEE_SOURCE, sourceRef } });
  if (existing) return existing;
  return tx.accountingEntry.create({ data: {
    organizationId, type: "EXPENSE", status: "PAID", source: PAYSTACK_FEE_SOURCE, sourceRef, invoiceNumber,
    currency: "GHS", amount: cedisFromPesewas(feePesewas), serviceName: "Paystack fee",
    detail: `${description}. Paystack reference ${reference}.`, paidAt,
  } });
};
