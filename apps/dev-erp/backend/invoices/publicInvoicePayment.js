// "Pay now" on the client's invoice link. The link token is the only input:
// the invoice, amount, currency and customer email all come from the server.
// One checkout at a time: an open Paystack link is verified and reused, so a
// client can never be handed a second checkout for the same balance.
import crypto from "node:crypto";
import { collectibleCents } from "./creditNotes.js";
import { settlePaystackInvoice } from "./paymentLedger.js";
import { createPaystackGateway } from "../payments/paystackGateway.js";
import { createPaystackPaymentLink } from "../payments/paystackRequests.js";
import { isPaystackLinkStale, retirePaystackLink } from "../payments/paystackLifecycle.js";

const PAYABLE_STATUSES = new Set(["SENT", "ACCEPTED", "OVERDUE"]);
const MIN_PESEWAS = 100n;
const UNPAID = new Set(["abandoned", "failed", "not_found"]);
const MESSAGES = {
  unavailable: "Online payment isn't available for this invoice. Please contact the sender.",
  confirming: "A payment on this invoice is being confirmed. Please contact the sender before paying again.",
  retry: "Your payment page is being prepared. Please try again in a moment.",
};

const isEligible = (invoice) => PAYABLE_STATUSES.has(invoice.status) && invoice.currency === "GHS"
  && Boolean(invoice.clientEmail?.trim()) && Number.isInteger(invoice.viewTokenIssuedByUserId)
  && collectibleCents(invoice) >= MIN_PESEWAS;

const findOpenIntent = (prisma, invoice) => prisma.devErpPaystackPaymentIntent.findFirst({
  where: { invoiceId: invoice.id, organizationId: invoice.organizationId, provider: "PAYSTACK", status: { in: ["PENDING", "NEEDS_REVIEW"] } },
  orderBy: { id: "desc" },
});

/** What the invoice page should offer: { state, amount }, amount in GHS. */
export const describeOnlinePayment = async ({ prisma, invoice, enabled }) => {
  if (!enabled || !isEligible(invoice)) return { state: "unavailable", amount: null };
  const open = await findOpenIntent(prisma, invoice);
  if (open?.status === "NEEDS_REVIEW") return { state: "confirming", amount: null };
  // Staff may have requested part of the balance, such as a deposit.
  const reusable = open?.checkoutUrl && !isPaystackLinkStale(open);
  return { state: "available", amount: Number(reusable ? open.amountPesewas : collectibleCents(invoice)) / 100 };
};

export const createPublicInvoicePaymentHandler = ({
  prisma, resolveInvoiceWithToken, getConfig, writeAuditLog, environment,
  gatewayFactory = createPaystackGateway, createLink = createPaystackPaymentLink,
  settle = settlePaystackInvoice, retireLink = retirePaystackLink,
  deliverReceipt = async () => null, now = () => new Date(),
}) => async (req, res) => {
  res.set("Cache-Control", "no-store");
  const refuse = (kind, status = 409) => res.status(status).json({ error: MESSAGES[kind], code: `PAYMENT_${kind.toUpperCase()}` });
  const checkout = (intent) => res.json({ checkoutUrl: intent.checkoutUrl, amount: Number(intent.amountPesewas) / 100, currency: "GHS" });

  const invoice = await resolveInvoiceWithToken(req.params.token);
  if (!invoice) return res.status(404).json({ error: "Invoice link not found." });
  if (invoice.viewTokenExpiresAt && now() > new Date(invoice.viewTokenExpiresAt)) {
    return res.status(410).json({ error: "This invoice link has expired.", expired: true });
  }
  if (invoice.status === "PAID") return res.json({ paid: true });
  const config = getConfig();
  if (!config || !isEligible(invoice)) return refuse("unavailable");

  try {
    const gateway = gatewayFactory({ secretKey: config.secretKey });
    const open = await findOpenIntent(prisma, invoice);
    if (open?.status === "NEEDS_REVIEW") return refuse("confirming");
    if (open) {
      const result = await settle({ prisma, gateway, reference: open.reference }).catch((error) => {
        if (error?.notFound) return { settled: false, providerStatus: "not_found" };
        throw error;
      });
      if (result.settled) {
        await deliverReceipt(open.reference).catch(() => null);
        return res.json({ paid: true });
      }
      if (result.needsReview || ["reversed", "reversal_pending"].includes(result.providerStatus)) return refuse("confirming");
      if (UNPAID.has(result.providerStatus) && isPaystackLinkStale(open, now())) {
        await retireLink({
          prisma, gateway, reference: open.reference, organizationId: open.organizationId,
          userId: null, status: "EXPIRED", providerStatus: result.providerStatus, now: now(),
        });
      } else {
        return open.checkoutUrl ? checkout(open) : refuse("retry");
      }
    }

    const cents = collectibleCents(invoice);
    let link;
    try {
      link = await createLink({
        prisma, gateway, callbackUrl: config.callbackUrl, organizationId: invoice.organizationId,
        userId: invoice.viewTokenIssuedByUserId, idempotencyKey: crypto.randomUUID(), invoiceId: invoice.id,
        amount: `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`,
      });
    } catch (error) {
      if (error?.status !== 409) throw error;
      // A double click or a staff member created a link first: use that one.
      const winner = await findOpenIntent(prisma, invoice);
      return winner?.status === "PENDING" && winner.checkoutUrl ? checkout(winner) : refuse("retry");
    }
    await writeAuditLog(prisma, {
      organizationId: invoice.organizationId, action: "PAYSTACK_LINK_CREATED_BY_CLIENT", targetType: "invoice", targetId: String(invoice.id),
      source: "api", category: "financial", severity: "info", status: "ok",
      summary: `Client started a payment for invoice ${invoice.invoiceNumber} through its invoice link.`,
      actorType: "client", actorLabel: "Invoice link", requestId: String(req.headers?.["x-request-id"] || ""),
      metadata: { invoiceNumber: invoice.invoiceNumber, reference: link.reference, amountPesewas: link.amountPesewas, currency: link.currency, linkStatus: link.status },
    }, { environment });
    return link.checkoutUrl ? checkout(link) : refuse("retry", 503);
  } catch (error) {
    // Never expose provider responses or internal messages to the client.
    if (error?.status === 409) return refuse("confirming");
    return refuse("retry", 503);
  }
};
