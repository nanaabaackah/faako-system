import emailKit from "../../../../packages/email-kit/src/index.cjs";

const { EMAIL_THEMES, renderEmailLayout, renderKeyValueTable, renderPanel, renderParagraphs } = emailKit;

export const buildPaystackReceiptEmail = ({ brandName, customerName, description, reference, amountPesewas, settledAt }) => {
  const theme = EMAIL_THEMES.devErp;
  const amount = new Intl.NumberFormat("en-GH", { style: "currency", currency: "GHS" }).format(Number(amountPesewas) / 100);
  const confirmed = new Date(settledAt).toISOString().slice(0, 10);
  const rows = [["Payment for", description], ["Amount received", amount], ["Confirmed on", confirmed], ["Payment provider", "Paystack"], ["Reference", reference]];
  const intro = ["Hello " + customerName + ",", "Thank you. Your payment has been received and confirmed."];
  const subject = "Payment receipt from " + brandName.replace(/[\r\n]/g, " ");
  return {
    subject,
    text: [...intro, "", ...rows.map(([label, value]) => label + ": " + value), "", "Thank you,", brandName].join("\n"),
    html: renderEmailLayout({
      theme, brandName, brandTagline: "Payment confirmation", eyebrow: "Receipt",
      title: "Payment received", preheader: "Your payment has been confirmed.",
      introHtml: renderParagraphs(intro, { theme }),
      bodyHtml: renderPanel({ theme, title: "Payment details", bodyHtml: renderKeyValueTable(rows, { theme }) }),
      footerHtml: renderParagraphs(["Thank you,", brandName], { theme }),
    }),
  };
};

// Resend remembers an idempotency key for 24 hours. The first attempt is never
// before settlement, so after this long a repeat could reach the client twice.
const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;
const STALE_SENDING_MS = 10 * 60 * 1000;

/** null when nothing can be resent, otherwise "SAFE" or "MAY_DUPLICATE". */
export const receiptResendState = (intent, now = new Date()) => {
  if (intent.status !== "SETTLED" || !intent.settledAt || ["reversed", "reversal_pending"].includes(intent.lastProviderStatus)) return null;
  const stuck = intent.receiptEmailStatus === "SENDING" && now - new Date(intent.receiptEmailClaimedAt ?? 0) > STALE_SENDING_MS;
  if (intent.receiptEmailStatus !== "REVIEW" && !stuck) return null;
  return now - new Date(intent.settledAt) < IDEMPOTENCY_WINDOW_MS ? "SAFE" : "MAY_DUPLICATE";
};

// Claim before the external call, independently of financial settlement. An
// ambiguous provider result is intentionally not retried automatically, even
// after the provider's idempotency window has expired. An admin may resend it.
export const createPaystackReceiptDelivery = ({ prisma, enabled, sendEmail }) => async (reference, { resend = false, acceptDuplicate = false, now = new Date() } = {}) => {
  if (!enabled()) return null;
  const intent = await prisma.devErpPaystackPaymentIntent.findUnique({
    where: { reference },
    include: { organization: { select: { name: true } }, invoice: { select: { invoiceNumber: true, clientName: true, organizationId: true } }, standalonePayment: { select: { description: true, customerName: true, organizationId: true } } },
  });
  if (!intent || intent.status !== "SETTLED" || !intent.settledAt || ["reversed", "reversal_pending"].includes(intent.lastProviderStatus)) return null;
  const resendState = resend ? receiptResendState(intent, now) : null;
  if (intent.receiptEmailStatus !== "NOT_SENT" && !resendState) return { status: intent.receiptEmailStatus };
  if (resendState === "MAY_DUPLICATE" && !acceptDuplicate) return { status: intent.receiptEmailStatus, needsConfirmation: true };
  const target = intent.type === "INVOICE" ? intent.invoice : intent.standalonePayment;
  if (!target || target.organizationId !== intent.organizationId || !intent.customerEmail) return null;
  const brandName = intent.organization?.name || "Faako";
  const message = buildPaystackReceiptEmail({
    brandName, customerName: target.clientName || target.customerName || "Customer",
    description: intent.type === "INVOICE" ? "Invoice " + target.invoiceNumber : target.description,
    reference: intent.reference, amountPesewas: intent.amountPesewas, settledAt: intent.settledAt,
  });
  const claimed = await prisma.devErpPaystackPaymentIntent.updateMany({
    // Match the claim we read, so two requests cannot both resend.
    where: { id: intent.id, status: "SETTLED", receiptEmailStatus: intent.receiptEmailStatus, receiptEmailClaimedAt: intent.receiptEmailClaimedAt ?? null },
    data: { receiptEmailStatus: "SENDING", receiptEmailClaimedAt: now },
  });
  if (claimed.count !== 1) return { status: "SENDING" };
  const attempted = resendState ? { resent: true } : {};
  try {
    await sendEmail({ ...message, organizationId: intent.organizationId, fromName: brandName, recipients: [intent.customerEmail], idempotencyKey: "dev-erp-paystack-receipt/" + intent.reference });
    await prisma.devErpPaystackPaymentIntent.updateMany({
      where: { id: intent.id, receiptEmailStatus: "SENDING" },
      data: { receiptEmailStatus: "SENT", receiptEmailSentAt: new Date() },
    });
    return { status: "SENT", ...attempted };
  } catch {
    await prisma.devErpPaystackPaymentIntent.updateMany({
      where: { id: intent.id, receiptEmailStatus: "SENDING" },
      data: { receiptEmailStatus: "REVIEW" },
    });
    return { status: "REVIEW", ...attempted };
  }
};
