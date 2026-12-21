import { PaystackGatewayError } from "./paystackGateway.js";
import { serializePaystackIntent } from "./paystackRequests.js";

// A pending link older than this may be expired once Paystack confirms that no
// payment completed. Expiry happens on verification, so no scheduler is needed.
export const PAYSTACK_LINK_EXPIRY_MS = 24 * 60 * 60 * 1000;

// Paystack reports these when no payment completed on the reference.
const INCOMPLETE_PROVIDER_STATUSES = new Set(["abandoned", "failed"]);

export const isPaystackLinkStale = (intent, now = new Date()) => (
  intent?.status === "PENDING" && intent.createdAt instanceof Date &&
  now.getTime() - intent.createdAt.getTime() >= PAYSTACK_LINK_EXPIRY_MS
);

const observeProvider = async (gateway, reference) => {
  try {
    return (await gateway.verify(reference)).status || "unknown";
  } catch (error) {
    if (error?.notFound) return "not_found";
    throw error;
  }
};

/**
 * Retire a pending link only after Paystack confirms that no payment completed
 * on it: the transaction is abandoned, failed or unknown to Paystack. A paid or
 * in-progress link is never retired. Pass providerStatus only when the caller
 * has just verified the same reference with Paystack.
 */
export const retirePaystackLink = async ({
  prisma, gateway, reference, organizationId, userId, status, providerStatus = null, actorLabel = null, now = new Date(),
}) => {
  if (!["CANCELLED", "EXPIRED"].includes(status)) throw new PaystackGatewayError("Unsupported payment link status.", 400);
  const intent = await prisma.devErpPaystackPaymentIntent.findFirst({ where: { reference, organizationId, provider: "PAYSTACK" } });
  if (!intent) throw new PaystackGatewayError("Payment request not found.", 404);
  if (intent.status !== "PENDING") throw new PaystackGatewayError("Only links awaiting payment can be cancelled.", 409);
  if (status === "EXPIRED" && !isPaystackLinkStale(intent, now)) throw new PaystackGatewayError("Payment link has not expired.", 409);
  const observed = providerStatus || await observeProvider(gateway, reference);
  if (observed === "success") throw new PaystackGatewayError("This link has been paid. Verify the payment instead.", 409);
  if (!INCOMPLETE_PROVIDER_STATUSES.has(observed) && observed !== "not_found") {
    throw new PaystackGatewayError("A payment on this link may still be in progress. Try again shortly.", 409);
  }
  return prisma.$transaction(async tx => {
    const updated = await tx.devErpPaystackPaymentIntent.updateMany({
      where: { id: intent.id, status: "PENDING" },
      data: { status, lastProviderStatus: observed, lastProviderCheckedAt: now },
    });
    if (updated.count !== 1) throw new PaystackGatewayError("Payment link changed. Refresh and try again.", 409);
    const cancelled = status === "CANCELLED";
    await tx.auditLog.create({ data: {
      userId: userId ?? intent.createdByUserId, organizationId: intent.organizationId,
      action: cancelled ? "PAYSTACK_LINK_CANCELLED" : "PAYSTACK_LINK_EXPIRED",
      targetType: intent.type === "INVOICE" ? "invoice" : "standalone-payment",
      targetId: String(intent.type === "INVOICE" ? intent.invoiceId : intent.standalonePaymentId),
      source: "api", category: "financial", severity: "info", status: "ok",
      summary: cancelled ? "Cancelled an unpaid Paystack payment link." : "Expired an unpaid Paystack payment link.",
      actorType: cancelled ? "user" : "system", actorLabel: actorLabel || (cancelled ? null : "Paystack verification"),
      metadata: { reference, providerStatus: observed, amountPesewas: Number(intent.amountPesewas), currency: intent.currency },
    } });
    return serializePaystackIntent({ ...intent, status, lastProviderStatus: observed, lastProviderCheckedAt: now });
  });
};
