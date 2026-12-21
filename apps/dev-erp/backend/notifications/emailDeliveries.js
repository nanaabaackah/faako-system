const PAGE_SIZE = 30;
const clean = (value, max) => String(value ?? "").replace(/[^\w.-]/g, "_").slice(0, max);

/**
 * Wraps the email sender so every attempt is recorded. A failed record never
 * stops an email, and neither the subject nor the message is stored.
 */
export const withDeliveryLog = ({ prisma, send, logger }) => async ({ kind, organizationId, ...message }) => {
  const record = async (status, recipients, errorCode = null) => {
    try {
      await prisma.emailDelivery.create({ data: { kind: kind || "OTHER", organizationId: organizationId ?? null, recipients, status, errorCode } });
    } catch (error) {
      logger?.warn({ eventName: "email.delivery_log.failed", errorCode: clean(error?.code || "EMAIL_LOG_FAILED", 60) }, "Email delivery could not be recorded");
    }
  };
  try {
    const result = await send(message);
    await record("SENT", result?.deliveryRecipients ?? []);
    return result;
  } catch (error) {
    // Only a code is kept: provider messages can repeat addresses or content.
    const intended = Array.isArray(message.recipients) ? message.recipients : [message.recipients];
    await record("FAILED", intended.filter(Boolean).map(String), clean(error?.code || error?.statusCode || "EMAIL_SEND_FAILED", 60));
    throw error;
  }
};

export const registerEmailDeliveryRoutes = (app, { prisma, authMiddleware, requireAdmin, isGlobalAdmin }) => {
  app.get("/api/reports/email-deliveries", authMiddleware, requireAdmin, async (req, res) => {
    const beforeId = Number(req.query?.beforeId);
    const rows = await prisma.emailDelivery.findMany({
      where: {
        // Emails with no organisation, such as service alerts, are for the platform administrator.
        ...(isGlobalAdmin(req.user) ? {} : { organizationId: req.user.organizationId }),
        ...(Number.isInteger(beforeId) && beforeId > 0 ? { id: { lt: beforeId } } : {}),
      },
      orderBy: { id: "desc" },
      take: PAGE_SIZE + 1,
      select: { id: true, kind: true, recipients: true, status: true, errorCode: true, createdAt: true },
    });
    const deliveries = rows.slice(0, PAGE_SIZE);
    res.set?.("Cache-Control", "private, no-store");
    res.json({ deliveries, nextBeforeId: rows.length > PAGE_SIZE ? deliveries.at(-1).id : null });
  });
};
