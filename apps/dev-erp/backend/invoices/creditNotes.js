// Credit notes reduce what an invoice still asks the client to pay, without
// editing the invoice total, its line items or its payment ledger. They cover
// downward amendments and agreed reductions (owner decision N-4).
//
// Rules:
// - only active invoices (SENT, ACCEPTED, OVERDUE) can be credited;
// - a credit note covers only the unpaid balance, net of payments awaiting
//   verification. Money already received is returned through a refund instead;
// - no credit while a Paystack link can still be paid or a Paystack payment is
//   in review, because the client could still pay the old amount;
// - credit notes are immutable and numbered CN-YYYYMM-OOO-NNNN per organization;
// - a fully credited invoice becomes PAID if anything was paid, otherwise VOID.
import crypto from "node:crypto";
import { lockOrganizationForNumbering } from "./invoiceNumbering.js";
import { retryTransaction } from "./paymentLedger.js";
import { assertNoPendingPaystackLink, PendingPaymentLinkError } from "../payments/pendingLinkGuard.js";

export const CREDITABLE_STATUSES = new Set(["SENT", "ACCEPTED", "OVERDUE"]);
const SEQUENCE = /^\d+$/;

export class CreditNoteError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const centsFromAmount = (value) => {
  const text = String(value ?? "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
};

const decimalString = (cents) => `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
const cents = (value) => centsFromAmount(typeof value?.toFixed === "function" ? value.toFixed(2) : Number(value ?? 0).toFixed(2)) ?? 0n;

/** Amount the client still owes: total - credited - paid, never negative. */
export const collectibleCents = (invoice) => {
  const balance = cents(invoice.total) - cents(invoice.creditedAmount) - cents(invoice.paidAmount);
  return balance > 0n ? balance : 0n;
};

/** Invoice total after credit notes, in major units. */
export const netInvoiceTotal = (invoice) => Number(decimalString(cents(invoice.total) - cents(invoice.creditedAmount)));

export const creditNotePrefix = (organizationId, date = new Date()) => {
  const stamp = `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  return `CN-${stamp}-${String(organizationId).padStart(3, "0")}`;
};

const allocateCreditNoteNumber = async (tx, organizationId, date) => {
  await lockOrganizationForNumbering(tx, organizationId);
  const prefix = creditNotePrefix(organizationId, date);
  const rows = await tx.invoiceCreditNote.findMany({
    where: { organizationId, creditNoteNumber: { startsWith: `${prefix}-` } },
    select: { creditNoteNumber: true },
  });
  const highest = rows.reduce((max, { creditNoteNumber }) => {
    const suffix = creditNoteNumber.slice(prefix.length + 1);
    return SEQUENCE.test(suffix) ? Math.max(max, Number(suffix)) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
};

export const serializeCreditNote = (note) => ({
  id: note.id,
  invoiceId: note.invoiceId,
  creditNoteNumber: note.creditNoteNumber,
  amount: Number(note.amount),
  currency: note.currency,
  reason: note.reason,
  issuedAt: note.issuedAt instanceof Date ? note.issuedAt.toISOString() : note.issuedAt,
  issuedBy: note.issuedByUser ? { id: note.issuedByUser.id, fullName: note.issuedByUser.fullName ?? null } : null,
});

export const parseCreditNoteRequest = (body = {}, idempotencyKey) => {
  const amountCents = centsFromAmount(typeof body.amount === "number" ? body.amount.toFixed(2) : body.amount);
  if (amountCents === null || amountCents <= 0n) {
    throw new CreditNoteError(400, "amount must be greater than 0 with no more than two decimal places.", "INVALID_AMOUNT");
  }
  if (typeof body.amount === "number" && Math.round(body.amount * 100) !== Number(amountCents)) {
    throw new CreditNoteError(400, "amount must have no more than two decimal places.", "INVALID_AMOUNT");
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) {
    throw new CreditNoteError(400, "Give a reason between 3 and 500 characters.", "INVALID_REASON");
  }
  const key = typeof idempotencyKey === "string" ? idempotencyKey.trim().slice(0, 160) : "";
  if (key.length < 8) throw new CreditNoteError(400, "Provide an Idempotency-Key of at least 8 characters.", "IDEMPOTENCY_KEY_REQUIRED");
  return { amountCents, reason, key };
};

const fingerprint = ({ invoiceId, amountCents, reason }) =>
  crypto.createHash("sha256").update(JSON.stringify([invoiceId, String(amountCents), reason])).digest("hex");

const invoiceInclude = {
  organization: { select: { id: true, name: true, slug: true } },
  lineItems: { orderBy: { sortOrder: "asc" } },
};

const pendingVerificationCents = async (tx, invoiceId) => {
  const result = await tx.invoicePayment.aggregate({
    where: { invoiceId, verificationStatus: "PENDING_VERIFICATION" },
    _sum: { amount: true },
  });
  return cents(result?._sum?.amount ?? 0);
};

/**
 * Issue a credit note. `invoiceWhere` must already be tenant-scoped by the
 * caller. Returns { status, body } for errors, or { status: 201|200, note,
 * invoice, before, after, replay } on success.
 */
export const issueCreditNote = async ({ prisma, invoiceWhere, request, userId, auditContext = {}, now = () => new Date() }) => {
  const invoice = await prisma.invoice.findFirst({ where: invoiceWhere, select: { id: true, organizationId: true } });
  if (!invoice) return { status: 404, body: { error: "Invoice not found." } };
  const requestFingerprint = fingerprint({ invoiceId: invoice.id, amountCents: request.amountCents, reason: request.reason });

  const replay = async () => {
    const existing = await prisma.invoiceCreditNote.findUnique({
      where: { organizationId_idempotencyKey: { organizationId: invoice.organizationId, idempotencyKey: request.key } },
    });
    if (!existing) return null;
    if (existing.requestFingerprint !== requestFingerprint) {
      return { status: 409, body: { error: "This idempotency key was already used for a different credit note.", code: "IDEMPOTENCY_CONFLICT" } };
    }
    const current = await prisma.invoice.findUnique({ where: { id: existing.invoiceId }, include: invoiceInclude });
    return { status: 200, note: existing, invoice: current, replay: true };
  };

  const replayed = await replay();
  if (replayed) return replayed;

  try {
    return await retryTransaction(prisma, async (tx) => {
      await tx.$queryRawUnsafe('SELECT "id" FROM "Invoice" WHERE "id" = $1 FOR UPDATE', invoice.id);
      const locked = await tx.invoice.findFirst({ where: { ...invoiceWhere, id: invoice.id }, include: invoiceInclude });
      if (!locked) throw new CreditNoteError(404, "Invoice not found.", "NOT_FOUND");
      if (!CREDITABLE_STATUSES.has(locked.status)) {
        throw new CreditNoteError(409, "Only sent, accepted or overdue invoices can be credited.", "INVOICE_NOT_CREDITABLE");
      }
      await assertNoPendingPaystackLink(tx, {
        invoiceId: locked.id, organizationId: locked.organizationId, action: "issue a credit note", includeReview: true,
      });
      const available = collectibleCents(locked) - await pendingVerificationCents(tx, locked.id);
      if (request.amountCents > available) {
        throw new CreditNoteError(409, `The credit note can cover at most ${locked.currency} ${decimalString(available > 0n ? available : 0n)}, the unpaid balance. Refund money already received instead.`, "CREDIT_EXCEEDS_BALANCE");
      }

      const issuedAt = now();
      const creditNoteNumber = await allocateCreditNoteNumber(tx, locked.organizationId, issuedAt);
      const note = await tx.invoiceCreditNote.create({ data: {
        organizationId: locked.organizationId,
        invoiceId: locked.id,
        creditNoteNumber,
        amount: decimalString(request.amountCents),
        currency: locked.currency,
        reason: request.reason,
        issuedAt,
        issuedByUserId: userId,
        idempotencyKey: request.key,
        requestFingerprint,
      } });

      const creditedCents = cents(locked.creditedAmount) + request.amountCents;
      const paidCents = cents(locked.paidAmount);
      const settled = cents(locked.total) - creditedCents - paidCents <= 0n;
      const data = { creditedAmount: decimalString(creditedCents) };
      if (settled) {
        data.status = paidCents > 0n ? "PAID" : "VOID";
        data.paidAt = paidCents > 0n ? issuedAt : null;
      }
      const updated = await tx.invoice.update({ where: { id: locked.id }, data, include: invoiceInclude });
      await tx.auditLog.create({ data: {
        userId,
        organizationId: locked.organizationId,
        action: "INVOICE_CREDIT_NOTE_ISSUED",
        targetType: "invoice",
        targetId: String(locked.id),
        source: "api",
        category: "financial",
        severity: "warning",
        status: "ok",
        actorLabel: auditContext.actorLabel ?? null,
        requestId: auditContext.requestId ?? "",
        ipAddress: auditContext.ipAddress ?? null,
        summary: `Issued credit note ${creditNoteNumber} for ${locked.currency} ${decimalString(request.amountCents)} against invoice ${locked.invoiceNumber}.`,
        metadata: {
          invoiceNumber: locked.invoiceNumber,
          creditNoteId: note.id,
          creditNoteNumber,
          amount: decimalString(request.amountCents),
          currency: locked.currency,
          balanceBefore: decimalString(collectibleCents(locked)),
          balanceAfter: decimalString(collectibleCents(updated)),
          statusBefore: locked.status,
          statusAfter: updated.status,
        },
      } });
      return { status: 201, note, invoice: updated, replay: false };
    });
  } catch (error) {
    if (error?.code === "P2002") {
      const again = await replay();
      if (again) return again;
    }
    if (error instanceof CreditNoteError || error instanceof PendingPaymentLinkError) {
      return { status: error.status ?? 409, body: { error: error.message, code: error.code } };
    }
    if (error?.status && error?.code) return { status: error.status, body: { error: error.message, code: error.code } };
    throw error;
  }
};
