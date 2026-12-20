import { pendingLinkWhere } from "../payments/pendingLinkGuard.js";

// A client may accept or decline a quotation through its link. An issued
// invoice is a payment request: declining it online would void a debt and
// strand payments, so clients are asked to contact the sender instead.
const RESPONSES = {
  accept: { status: "ACCEPTED", message: "Quotation accepted. Thank you!", action: "INVOICE_QUOTATION_ACCEPTED_BY_CLIENT", summary: "accepted" },
  decline: { status: "DECLINED", message: "Quotation declined.", action: "INVOICE_QUOTATION_DECLINED_BY_CLIENT", summary: "declined" },
};
const RESPONDED_STATUSES = new Set(["ACCEPTED", "DECLINED"]);

export const createPublicInvoiceResponseHandler = ({ prisma, resolveInvoiceWithToken, writeAuditLog, environment, now = () => new Date() }) => (kind) => {
  const response = RESPONSES[kind];
  if (!response) throw new Error(`Unknown invoice response: ${kind}`);
  return async (req, res) => {
    const invoice = await resolveInvoiceWithToken(req.params.token);
    if (!invoice) return res.status(404).json({ error: "Invoice link not found." });
    const date = now();
    if (invoice.viewTokenExpiresAt && date > new Date(invoice.viewTokenExpiresAt)) {
      return res.status(410).json({ error: "This invoice link has expired.", expired: true });
    }
    if (RESPONDED_STATUSES.has(invoice.status)) return res.status(409).json({ error: "This quotation has already been responded to." });
    if (invoice.status !== "QUOTATION") {
      return res.status(409).json({ error: "This invoice can't be accepted or declined online. Please contact the sender." });
    }
    // Conditional on the status read above, so a concurrent response or staff
    // change wins instead of being overwritten.
    const updated = await prisma.invoice.updateMany({
      where: { id: invoice.id, status: "QUOTATION", ...pendingLinkWhere },
      data: { status: response.status, respondedAt: date },
    });
    if (updated.count !== 1) return res.status(409).json({ error: "This quotation has already been responded to." });
    await writeAuditLog(prisma, {
      organizationId: invoice.organizationId, action: response.action, targetType: "invoice", targetId: String(invoice.id),
      source: "api", category: "financial", severity: "info", status: "ok",
      summary: `Client ${response.summary} quotation ${invoice.invoiceNumber} through its invoice link.`,
      actorType: "client", actorLabel: "Invoice link",
      requestId: String(req.headers?.["x-request-id"] || ""),
      metadata: { invoiceNumber: invoice.invoiceNumber, previousStatus: invoice.status },
    }, { environment });
    return res.json({ message: response.message });
  };
};
