import { receiptResendState } from "./paystackReceipt.js";
import crypto from "node:crypto";
import { PaystackGatewayError, parseGhsPesewas } from "./paystackGateway.js";
import { retryTransaction } from "../invoices/paymentLedger.js";

const fail = (message, status = 400) => { throw new PaystackGatewayError(message, status); };
const positiveId = (value) => Number.isSafeInteger(value) && value > 0;
const text = (value, max, label) => {
  const cleaned = typeof value === "string" ? value.trim() : "";
  if (!cleaned || cleaned.length > max) fail(`Valid ${label} is required.`);
  return cleaned;
};
const email = (value) => {
  const cleaned = text(value, 254, "customer email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) fail("Valid customer email is required.");
  return cleaned;
};
const balanceCents = (value) => {
  const parts = String(value ?? 0).match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!parts) fail("Payment balance requires reconciliation.", 409);
  return BigInt(parts[1]) * 100n + BigInt((parts[2] || "").padEnd(2, "0"));
};

export const serializePaystackIntent = (intent) => ({
  reference: intent.reference, type: intent.type, invoiceId: intent.invoiceId,
  standalonePaymentId: intent.standalonePaymentId, amountPesewas: Number(intent.amountPesewas),
  currency: intent.currency, status: intent.status, checkoutUrl: intent.status === "PENDING" ? intent.checkoutUrl : null,
  receiptEmailStatus: intent.receiptEmailStatus || "NOT_SENT",
  receiptResend: receiptResendState(intent),
  lastProviderStatus: intent.lastProviderStatus || null,
  lastProviderCheckedAt: intent.lastProviderCheckedAt || null,
  reviewReason: intent.status === "NEEDS_REVIEW" ? intent.reviewReason || null : null,
  reviewRequiredAt: intent.status === "NEEDS_REVIEW" ? intent.reviewRequiredAt || null : null,
});

// Scope and actor must come from the authenticated server, not untrusted request data.
// An uncertain initialization is never automatically replaced by another charge.
export const createPaystackPaymentLink = async ({ prisma, gateway, callbackUrl, organizationId, userId, idempotencyKey, invoiceId = null, standalone = null, amount }) => {
  if (!positiveId(organizationId) || !positiveId(userId)) fail("Organization access is required.", 403);
  if (!/^[A-Za-z0-9.=-]{16,160}$/.test(idempotencyKey || "")) fail("A valid Idempotency-Key is required.");
  if ((invoiceId !== null) === (standalone !== null) || (invoiceId !== null && !positiveId(invoiceId))) fail("Choose an invoice or a standalone payment.");
  let callback;
  try { callback = new URL(callbackUrl); } catch { fail("Payment callback is not configured.", 503); }
  if (callback.protocol !== "https:" || callback.username || callback.password || callback.hash) fail("Payment callback is not configured.", 503);
  const requested = BigInt(parseGhsPesewas(amount));
  const reference = "DEV-" + crypto.createHash("sha256").update(`${organizationId}:${idempotencyKey}`).digest("hex");
  const customer = standalone ? { customerName: text(standalone.customerName, 160, "customer name"), customerEmail: email(standalone.customerEmail), description: text(standalone.description, 240, "description") } : null;
  const checkReplay = async (tx, existing) => {
    if (existing.organizationId !== organizationId || existing.type !== (invoiceId ? "INVOICE" : "STANDALONE") || existing.invoiceId !== invoiceId || existing.amountPesewas !== requested) fail("Idempotency key was used for a different payment.", 409);
    if (customer) {
      const request = await tx.devErpStandalonePaymentRequest.findFirst({ where: { id: existing.standalonePaymentId, organizationId } });
      if (!request || Object.keys(customer).some(key => request[key] !== customer[key])) fail("Idempotency key was used for a different payment.", 409);
    }
    return { intent: existing, created: false };
  };
  let prepared;
  try {
    prepared = await retryTransaction(prisma, async tx => {
      if (invoiceId) await tx.$queryRawUnsafe('SELECT "id" FROM "Invoice" WHERE "id" = $1 AND "organizationId" = $2 FOR UPDATE', invoiceId, organizationId);
      else await tx.$queryRawUnsafe('SELECT "id" FROM "Organization" WHERE "id" = $1 FOR UPDATE', organizationId);
      const existing = await tx.devErpPaystackPaymentIntent.findUnique({ where: { reference } });
      if (existing) return checkReplay(tx, existing);
      let customerEmail, standalonePaymentId = null;
      if (invoiceId) {
        const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, organizationId, archivedAt: null } });
        if (!invoice) fail("Invoice not found.", 404);
        if (invoice.currency !== "GHS" || !["SENT", "ACCEPTED", "OVERDUE"].includes(invoice.status)) fail("Invoice is not eligible for Paystack.", 409);
        const balance = balanceCents(invoice.total) - balanceCents(invoice.creditedAmount ?? 0) - balanceCents(invoice.paidAmount);
        if (requested > balance) fail("Payment exceeds the outstanding invoice balance.", 409);
        const pending = await tx.devErpPaystackPaymentIntent.findFirst({ where: { invoiceId, organizationId, status: "PENDING" } });
        if (pending) fail("An existing payment link requires settlement or reconciliation.", 409);
        customerEmail = email(invoice.clientEmail);
      } else {
        customerEmail = customer.customerEmail;
        // Prevent accidental duplicates after a lost response or browser reload.
        // Distinct orders should have distinct descriptions.
        const pending = await tx.devErpPaystackPaymentIntent.findFirst({
          where: {
            organizationId, type: "STANDALONE", provider: "PAYSTACK", status: "PENDING",
            amountPesewas: requested, customerEmail,
            standalonePayment: { is: { organizationId, ...customer } },
          },
          select: { id: true },
        });
        if (pending) fail("An identical payment request is still outstanding. Review its existing link.", 409);
        const request = await tx.devErpStandalonePaymentRequest.create({ data: { organizationId, createdByUserId: userId, ...customer, currency: "GHS", requestedPesewas: requested } });
        standalonePaymentId = request.id;
      }
      const intent = await tx.devErpPaystackPaymentIntent.create({ data: {
        reference, organizationId, createdByUserId: userId, type: invoiceId ? "INVOICE" : "STANDALONE", invoiceId,
        standalonePaymentId, customerEmail, amountPesewas: requested, currency: "GHS",
      } });
      return { intent, created: true };
    });
  } catch (error) {
    if (error?.code !== "P2002") throw error;
    const existing = await prisma.devErpPaystackPaymentIntent.findUnique({ where: { reference } });
    if (!existing) throw error;
    prepared = await checkReplay(prisma, existing);
  }
  if (!prepared.created) return serializePaystackIntent(prepared.intent);
  // External calls must stay outside retryable database transactions. If
  // initialization has an uncertain outcome, return the durable request
  // rather than issuing another checkout or encouraging a fresh request.
  let checkout;
  try {
    checkout = await gateway.initialize({ reference, amountPesewas: Number(requested), email: prepared.intent.customerEmail, callbackUrl: callback.toString() });
  } catch (error) {
    // A definitive refusal created no transaction, so the request must not
    // block the invoice. An uncertain outcome stays PENDING until verified.
    if (error?.rejected) {
      await prisma.devErpPaystackPaymentIntent.updateMany({
        where: { id: prepared.intent.id, status: "PENDING", checkoutUrl: null },
        data: { status: "FAILED", lastProviderCheckedAt: new Date() },
      });
    }
    const current = await prisma.devErpPaystackPaymentIntent.findUniqueOrThrow({ where: { reference } });
    return serializePaystackIntent(current);
  }
  const updated = await prisma.devErpPaystackPaymentIntent.update({ where: { id: prepared.intent.id }, data: { checkoutUrl: checkout.authorizationUrl } });
  return serializePaystackIntent(updated);
};
