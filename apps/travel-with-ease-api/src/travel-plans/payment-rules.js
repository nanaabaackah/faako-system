import { z } from "zod";
import { TravelPlanError } from "./schema.js";

// Planning-fee ledger rules with no database access, shared by the API
// (payments.js) and the local CMS demo so both enforce the same checks.
const maximum = 1_000_000_000_000;
const amount = z.number().int().min(0).max(maximum);
const operationId = z.string().uuid();
// Staff tick this to confirm a payment above the balance, or a fee below the
// amount paid. Not stored: the note or reason and the audit record are.
const confirmOverpayment = z.boolean().default(false);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0,10) === value && value <= new Date().toISOString().slice(0,10);
}, "Use a valid payment date, not a future date.");
export const feeTermsSchema = z.object({
  operationId, expectedVersion: z.number().int().min(0).max(2147483646),
  currency: z.string().regex(/^[A-Z]{3}$/), feeMinor: amount, depositMinor: amount,
  reason: z.string().trim().min(1).max(500).nullable().default(null),
  confirmOverpayment,
}).strict().refine(value => value.depositMinor <= value.feeMinor, "Deposit cannot exceed the planning fee.");
export const paymentEntrySchema = z.object({
  operationId, expectedVersion: z.number().int().min(1).max(2147483646),
  amountMinor: amount.refine(value => value > 0), receivedDate: date,
  paymentReference: z.string().trim().min(1).max(160).nullable().default(null),
  note: z.string().trim().min(1).max(500).nullable().default(null),
  confirmOverpayment,
}).strict();
// Paying back credit: how it was paid (reference), when, and why are required.
export const paymentRefundSchema = z.object({
  operationId, expectedVersion: z.number().int().min(1).max(2147483646),
  amountMinor: amount.refine(value => value > 0), receivedDate: date,
  paymentReference: z.string().trim().min(1).max(160),
  note: z.string().trim().min(1).max(500),
}).strict();
export const paymentReversalSchema = z.object({
  operationId, expectedVersion: z.number().int().min(1).max(2147483646),
  paymentId: z.string().uuid(), receivedDate: date, note: z.string().trim().min(1).max(500),
}).strict();

export const conflict = message => new TravelPlanError(409,"conflict",message);
// Kinds staff can request. A reversal of a refund is stored as 'refund_reversal'
// (migration 051): the reversals route picks the stored kind from what it reverses.
export const LEDGER_KINDS = Object.freeze(["payment","reversal","refund"]);
export const STORED_KINDS = Object.freeze([...LEDGER_KINDS,"refund_reversal"]);
// Rows a reversal may target, and the kind the reversal is stored as.
export const REVERSIBLE = Object.freeze({ payment: "reversal", refund: "refund_reversal" });
export const ledgerSchemas = { payment: paymentEntrySchema, reversal: paymentReversalSchema, refund: paymentRefundSchema };
export const auditActions = { payment: "travel_plan.payment_recorded", overpayment: "travel_plan.overpayment_recorded", reversal: "travel_plan.payment_reversed", refund: "travel_plan.payment_refunded", refund_reversal: "travel_plan.refund_reversed" };
export const REFERENCE_GUARD = "travel_plan_payments_reference_guard";
export const duplicateReferenceMessage = "This payment reference is already recorded. Check the statement before recording it again.";

// The signed amount of one ledger row toward net paid, with each kind named.
// An unknown kind gives NULL, so it is never summed by accident; state()
// refuses a ledger that contains one.
export const ledgerAmountSql = (alias = "") => {
  const column = name => (alias ? alias + "." : "") + name;
  return `CASE ${column("kind")} WHEN 'payment' THEN ${column("amount_minor")} WHEN 'reversal' THEN -${column("amount_minor")} WHEN 'refund' THEN -${column("amount_minor")} WHEN 'refund_reversal' THEN ${column("amount_minor")} END`;
};

export function paymentSummary(terms, paidMinor = 0) {
  if (!Number.isSafeInteger(paidMinor) || paidMinor < 0) throw new Error("Invalid payment ledger total.");
  if (!terms) return { status: "not_configured", version: 0, currency: null, feeMinor: null, depositMinor: null, paidMinor, balanceMinor: null, overpaidMinor: null, depositConfirmed: false, fullyPaid: false };
  const feeMinor=Number(terms.fee_minor), depositMinor=Number(terms.deposit_minor);
  if (!Number.isSafeInteger(feeMinor) || !Number.isSafeInteger(depositMinor) || feeMinor < 0 || depositMinor < 0 || depositMinor > feeMinor) throw new Error("Invalid planning fee terms.");
  // Credit is whatever was paid above the fee; raising the fee uses it up.
  const balanceMinor=Math.max(0,feeMinor-paidMinor), overpaidMinor=Math.max(0,paidMinor-feeMinor);
  const depositConfirmed=paidMinor>=depositMinor, fullyPaid=paidMinor>=feeMinor;
  return { status: overpaidMinor>0?"overpaid":fullyPaid?"fully_paid":depositConfirmed?"deposit_confirmed":"awaiting_deposit", version:terms.version,currency:terms.currency,feeMinor,depositMinor,paidMinor,balanceMinor,overpaidMinor,depositConfirmed,fullyPaid };
}

// Ledger rules, shared by the API and the local CMS demo. Each returns the
// change to net paid or throws a 409 with wording staff can act on.
export function ledgerChange(kind, value, summary, original = null) {
  if (kind === "payment") {
    if (value.amountMinor > summary.balanceMinor && !(value.confirmOverpayment && value.note)) {
      throw conflict("This payment is more than the outstanding balance. Confirm the overpayment and add a note.");
    }
    return value.amountMinor;
  }
  if (kind === "refund") {
    if (value.amountMinor > summary.overpaidMinor) throw conflict("A refund cannot be more than the client's unresolved credit.");
    return -value.amountMinor;
  }
  if (kind === "reversal") {
    if (!original) throw conflict("This entry is unavailable or has already been reversed.");
    // Reversing a refund gives the credit back; reversing a payment takes it off.
    if (original.kind === "refund") return original.amountMinor;
    if (original.amountMinor > summary.paidMinor) throw conflict("Payment history requires reconciliation.");
    return -original.amountMinor;
  }
  throw new TravelPlanError(400,"validation_error","Invalid payment action.");
}
export function assertFeeTerms(value, summary) {
  if (value.feeMinor < summary.paidMinor && !(value.confirmOverpayment && value.reason)) {
    throw conflict("A fee below the amount already paid leaves the client in credit. Confirm it and give a reason.");
  }
}
export const isOverpayment = (kind, value, summary) => kind === "payment" && value.amountMinor > summary.balanceMinor;

// Call while holding the plan row lock; ledger mutations take the same lock.
export function assertPackDeposit(plan, summary) {
  if (plan.stage === "pack" && !summary?.depositConfirmed) {
    throw conflict("Confirm the required planning deposit before continuing.");
  }
}

// A first send needs an approved pack. Resending or replacing a link also
// works once the first email has marked it delivered.
export function assertPackDelivery(plan, summary, statuses = ["approved"]) {
  if (plan.stage !== "pack" || !statuses.includes(plan.status) || !plan.approved_revision_id) {
    throw conflict("Approve the travel pack before delivery.");
  }
  if (!summary?.fullyPaid) throw conflict("Confirm the outstanding planning balance before delivery.");
}
