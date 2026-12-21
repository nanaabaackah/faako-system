// Client invoice links. Owner decision, 21 Dec 2026: a link works until 30 days
// after the due date, and staff can email a new one. Quotation links keep
// their own shorter lifetime.
const DAY_MS = 24 * 60 * 60 * 1000;
export const INVOICE_LINK_DAYS = 30;
const RESENDABLE_STATUSES = ["SENT", "ACCEPTED", "OVERDUE"];

/**
 * End of the 30th day after the due date. An invoice that is already overdue,
 * or has no due date, gets 30 days from now.
 */
export const invoiceLinkExpiry = (dueDate, now = new Date()) => {
  const fromNow = now.getTime() + INVOICE_LINK_DAYS * DAY_MS;
  const due = dueDate ? new Date(dueDate).getTime() : Number.NaN;
  return new Date(Number.isFinite(due) ? Math.max(due + (INVOICE_LINK_DAYS + 1) * DAY_MS, fromNow) : fromNow);
};

/**
 * Email the client a new link and stop the previous one working. The new token
 * is saved before the email goes out, on condition that the old one is still
 * current, so a double click cannot email a dead link. If the email fails, the
 * previous link is restored.
 */
export const createInvoiceLinkResendHandler = ({
  prisma, isGlobalAdmin, parseInvoiceId, generateToken, buildViewUrl, deliverInvoice, serializeInvoice, writeAuditLog, environment, now = () => new Date(),
}) => async (req, res) => {
  const invoiceId = parseInvoiceId(req.params.id);
  if (!invoiceId) return res.status(400).json({ error: "Invoice id must be a valid number." });
  const include = { organization: { select: { id: true, name: true, slug: true } }, lineItems: { orderBy: { sortOrder: "asc" } } };
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, archivedAt: null, ...(isGlobalAdmin(req.user) ? {} : { organizationId: req.user.organizationId }) },
    include,
  });
  if (!invoice) return res.status(404).json({ error: "Invoice not found." });
  if (!RESENDABLE_STATUSES.includes(invoice.status)) {
    return res.status(409).json({ error: "Only sent, accepted or overdue invoices can have their link resent." });
  }

  const viewToken = generateToken();
  const viewInvoiceUrl = buildViewUrl(viewToken);
  if (!viewInvoiceUrl) return res.status(503).json({ error: "Invoice links are not configured." });
  const link = { viewToken, viewTokenExpiresAt: invoiceLinkExpiry(invoice.dueDate, now()), viewTokenIssuedByUserId: req.user.userId };
  const reserved = await prisma.invoice.updateMany({
    where: { id: invoice.id, viewToken: invoice.viewToken, status: { in: RESENDABLE_STATUSES }, archivedAt: null },
    data: link,
  });
  if (reserved.count !== 1) return res.status(409).json({ error: "This invoice changed or its link was just resent. Reload and check before trying again." });

  let delivery;
  try {
    delivery = await deliverInvoice({ ...invoice, ...link }, viewInvoiceUrl);
  } catch (error) {
    await prisma.invoice.updateMany({
      where: { id: invoice.id, viewToken },
      data: { viewToken: invoice.viewToken, viewTokenExpiresAt: invoice.viewTokenExpiresAt, viewTokenIssuedByUserId: invoice.viewTokenIssuedByUserId },
    });
    return res.status(error.status ?? 502).json({ error: error.message || "Unable to send invoice email. Please retry." });
  }

  await writeAuditLog(prisma, {
    userId: req.user.userId, organizationId: invoice.organizationId, action: "INVOICE_LINK_RESENT", targetType: "invoice", targetId: String(invoice.id),
    source: "api", category: "financial", severity: "info", status: "ok",
    summary: `Emailed a new client link for invoice ${invoice.invoiceNumber}.`,
    actorLabel: req.user.fullName || req.user.email || null,
    requestId: String(req.headers?.["x-request-id"] || ""), ipAddress: req.ip ?? null,
    metadata: { invoiceNumber: invoice.invoiceNumber, expiresAt: link.viewTokenExpiresAt.toISOString() },
  }, { environment });
  const updated = await prisma.invoice.findUnique({ where: { id: invoice.id }, include });
  return res.json({ ...serializeInvoice(updated), ...delivery });
};
