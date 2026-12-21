import { sanitizeText } from "../monitoring.security.js";
import { buildMonitoringAlertEmailContent } from "./alertEmailTemplate.js";

const safeError = (error) => {
  const code = sanitizeText(error?.code || error?.name, 40);
  return code && code !== "Error" ? `Notification provider failed (${code}).` : "Notification provider failed.";
};


export const createAlertDelivery = ({ prisma, channelCrypto, sendEmail, options = {} }) => {
  const decodeConfig = (channel) => {
    if (!channel.encryptedConfig) return {};
    if (!channelCrypto) throw new Error("Monitoring channel encryption is not configured.");
    return JSON.parse(channelCrypto.decrypt(channel.encryptedConfig));
  };

  const deliver = async ({ event, channel, incident, db = prisma }) => {
    if (!channel?.enabled) return { status: "SKIPPED", errorSummary: "Notification channel is disabled." };
    if (channel.type === "IN_APP") {
      const prefix = { RECOVERED: "Service recovered", REPEATED: "Incident update", ESCALATED: "Incident escalated" }[event.eventType] || `${incident.severity} incident`;
      const label = event.eventType === "RECOVERED" ? (incident.service?.name || "Monitored service") : (incident.title || incident.summary);
      await db.monitoringNotification.create({ data: { organizationId: incident.organizationId, incidentId: incident.id, type: event.eventType, title: sanitizeText(`${prefix}: ${label}`, 180), message: sanitizeText(event.safeSummary || incident.summary, 300) || "Monitoring incident updated.", link: `/system-health?incident=${incident.id}` } });
      return { status: "SENT" };
    }
    if (channel.type === "EMAIL") {
      const config = decodeConfig(channel);
      if (!Array.isArray(config.recipients) || !config.recipients.length) return { status: "SKIPPED", errorSummary: "Email recipients are not configured." };
      const content = buildMonitoringAlertEmailContent({ event, incident, appBaseUrl: options.appBaseUrl });
      await sendEmail({ kind: "SERVICE_ALERT", organizationId: incident.organizationId, fromEmail: options.emailFrom, fromName: "Dev ERP Monitoring", recipients: config.recipients, replyTo: options.emailReplyTo, ...content, ...(event.id ? { idempotencyKey: `dev-erp-monitoring/${incident.service?.environment || "unknown"}/${event.id}` } : {}) });
      return { status: "SENT" };
    }
    return { status: "SKIPPED", errorSummary: `${channel.type} delivery is disabled until an approved provider is configured.` };
  };

  const maxRetries = options.maxRetries ?? 3;
  const retryDelayMs = options.retryDelayMs ?? 30_000;
  const leaseMs = 5 * 60_000;

  const claim = async (db, event, now) => {
    const attemptCount = event.attemptCount ?? 0;
    return db.alertEvent.updateMany({
      where: { id: event.id, deliveryStatus: "PENDING", attemptCount, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
      data: { attemptCount: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + leaseMs) },
    });
  };

  const complete = (db, event, attemptCount, result) => db.alertEvent.updateMany({
    where: { id: event.id, deliveryStatus: "PENDING", attemptCount },
    data: { deliveryStatus: result.status, deliveredAt: result.status === "SENT" ? new Date() : null, nextAttemptAt: null, errorSummary: result.errorSummary || null },
  });

  return {
    async deliverEvent(event, channel, incident) {
      const previousAttempts = event.attemptCount ?? 0;
      if (previousAttempts >= maxRetries) {
        await prisma.alertEvent.updateMany({
          where: { id: event.id, deliveryStatus: "PENDING", attemptCount: previousAttempts, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }] },
          data: { deliveryStatus: "FAILED", nextAttemptAt: null, errorSummary: "Retry limit reached; verify delivery before resending." },
        });
        return prisma.alertEvent.findUnique({ where: { id: event.id } });
      }
      const attemptCount = previousAttempts + 1;
      const now = new Date();
      const deliverClaimed = async (db) => {
        const claimed = await claim(db, event, now);
        if (!claimed.count) return;
        const result = await deliver({ event, channel, incident, db });
        await complete(db, event, attemptCount, result);
      };
      if (channel?.type === "IN_APP") {
        // Notification insertion and delivery status commit together.
        try {
          await prisma.$transaction(deliverClaimed);
        } catch (error) {
          // The transaction rolled back; claim the failed attempt separately.
          const claimed = await claim(prisma, event, now);
          if (claimed.count) {
            await prisma.alertEvent.updateMany({ where: { id: event.id, deliveryStatus: "PENDING", attemptCount }, data: { deliveryStatus: attemptCount >= maxRetries ? "FAILED" : "PENDING", nextAttemptAt: attemptCount >= maxRetries ? null : new Date(Date.now() + retryDelayMs * attemptCount), errorSummary: safeError(error) } });
          }
        }
      } else {
        const claimed = await claim(prisma, event, now);
        if (claimed.count) {
          try {
            const result = await deliver({ event, channel, incident });
            await complete(prisma, event, attemptCount, result);
          } catch (error) {
            const exhausted = attemptCount >= maxRetries;
            await prisma.alertEvent.updateMany({ where: { id: event.id, deliveryStatus: "PENDING", attemptCount }, data: { deliveryStatus: exhausted ? "FAILED" : "PENDING", nextAttemptAt: exhausted ? null : new Date(Date.now() + retryDelayMs * attemptCount), errorSummary: safeError(error) } });
          }
        }
      }
      return prisma.alertEvent.findUnique({ where: { id: event.id } });
    },
    async testChannel(channel) {
      if (!channel?.enabled) return { status: "SKIPPED", errorSummary: "Notification channel is disabled." };
      if (channel.type === "IN_APP") return { status: "SKIPPED", errorSummary: "In-app channel is enabled. A live incident is required to test inbox delivery." };
      try {
        return await deliver({ channel, event: { eventType: "TEST", safeSummary: "This is a test of your Dev ERP notification channel. No incident has occurred." }, incident: { severity: "INFO", status: "TEST", title: "Monitoring channel test", service: { name: "Dev ERP Monitoring" } } });
      } catch (error) {
        return { status: "FAILED", errorSummary: safeError(error) };
      }
    },
    decodeConfig,
  };
};
