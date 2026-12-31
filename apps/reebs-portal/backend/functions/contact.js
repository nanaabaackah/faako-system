/* eslint-disable no-undef */
import {
  createCrmContactRequest,
} from "./_shared/crmContact.js";
import { createDatabaseClient } from "./_shared/databaseClient.js";
import { createLogger } from "./_shared/logger.js";
import { json, isCrossSiteBrowserRequest } from "./_shared/http.js";
import {
  getNotificationCatchallEmail,
  sendNotificationEmail,
} from "./_shared/email.js";
import { resolveConfiguredPublicOrganizationId } from "./_shared/organization.js";
import {
  applyWindowRateLimit,
  getRequestClientIp,
} from "./_shared/requestRateLimit.js";

const logger = createLogger("contact");

const MAX_NAME_LENGTH = 80;
const MAX_EMAIL_LENGTH = 120;
const MAX_PHONE_LENGTH = 25;
const MAX_TOPIC_LENGTH = 80;
const MAX_LOCATION_LENGTH = 120;
const MAX_MESSAGE_LENGTH = 1500;

const cleanText = (value, maxLength = 240) =>
  String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);

const cleanMessage = (value) =>
  String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);

const isValidEmail = (value) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());

const parseBody = (event = {}) => {
  const contentType = String(
    event.headers?.["content-type"]
      || event.headers?.["Content-Type"]
      || ""
  ).toLowerCase();

  if (contentType.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(event.body || ""));
  }

  try {
    return JSON.parse(event.body || "{}");
  } catch {
    return {};
  }
};

const getHeaderValue = (event, key) =>
  String(
    event?.headers?.[key]
    || event?.headers?.[key.toLowerCase()]
    || event?.headers?.[key.toUpperCase()]
    || ""
  ).trim();

const respond = (event, statusCode, payload = {}) =>
  json(event, statusCode, payload, {
    methods: "POST, OPTIONS",
    allowHeaders: "Content-Type",
  });

export async function handler(event = {}) {
  if (event.httpMethod === "OPTIONS") {
    return respond(event, 204);
  }

  if (event.httpMethod !== "POST") {
    return respond(event, 405, { error: "Method not allowed." });
  }

  if (isCrossSiteBrowserRequest(event)) {
    return respond(event, 403, { error: "Cross-site requests are not allowed." });
  }

  const body = parseBody(event);
  const botField = cleanText(body["bot-field"] || body.botField, 200);
  if (botField) {
    return respond(event, 200, {
      ok: true,
      message: "Thanks. We will review your message shortly.",
    });
  }

  const name = cleanText(body.name, MAX_NAME_LENGTH);
  const email = cleanText(body.email, MAX_EMAIL_LENGTH).toLowerCase();
  const phone = cleanText(body.phone, MAX_PHONE_LENGTH);
  const topic = cleanText(body.topic, MAX_TOPIC_LENGTH);
  const eventDate = cleanText(body.eventDate, 20);
  const location = cleanText(body.location, MAX_LOCATION_LENGTH);
  const message = cleanMessage(body.message);

  if (name.length < 2 || !isValidEmail(email) || phone.length < 7 || message.length < 10) {
    return respond(event, 400, {
      error: "Name, email, phone, and message are required.",
    });
  }

  // The shared client (pool, structured errors) replaces a pg.Client per request,
  // and logs carry the request ID (CS-11). Logs never include the visitor's details.
  const client = createDatabaseClient({ component: "contact-database" });
  const requestLogger = logger.child({ requestId: getHeaderValue(event, "x-request-id") || undefined });

  let crmResult = null;
  try {
    const rateLimit = await applyWindowRateLimit(client, {
      scope: "reebs-contact",
      identifier: `${getRequestClientIp(event)}:${email}`,
      limit: 8,
      windowMs: 10 * 60 * 1000,
    });
    if (!rateLimit.allowed) {
      return respond(event, 429, {
        error: "Too many contact requests. Please wait a few minutes and try again.",
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      });
    }

    const organizationId = await resolveConfiguredPublicOrganizationId(client);
    crmResult = await createCrmContactRequest(client, organizationId, {
      name,
      email,
      phone,
      topic,
      eventDate,
      location,
      message,
      source: "contact_form",
      metadata: {
        page: "contact",
        userAgent: cleanText(getHeaderValue(event, "user-agent"), 240),
        ip: getRequestClientIp(event),
      },
    }, {
      source: "website",
      actorLabel: "Website enquiry",
      requestId: getHeaderValue(event, "x-request-id") || null,
      ipAddress: getRequestClientIp(event),
    });
  } catch (error) {
    requestLogger.error({ err: error, eventName: "contact.save.failed" }, "Contact form CRM persistence failed");
    return respond(event, Number(error?.statusCode) || 500, {
      error: "We could not save your planning brief right now.",
    });
  } finally {
    await client.end().catch(() => {});
  }

  const subjectName = name || "Website visitor";
  const text = [
    "New REEBS planning brief",
    crmResult?.request?.id ? `Request ID: ${crmResult.request.id}` : "",
    crmResult?.customer?.id ? `CRM customer ID: ${crmResult.customer.id}` : "",
    crmResult?.customer?.deletedAt
      ? "This customer is archived. Reactivate them in Customers if you take the enquiry on."
      : "",
    "",
    `Name: ${name}`,
    `Email: ${email}`,
    `Phone: ${phone}`,
    `Topic: ${topic || "Not specified"}`,
    `Event date: ${eventDate || "Not specified"}`,
    `Location: ${location || "Not specified"}`,
    "",
    "Message:",
    message,
  ].join("\n");

  try {
    const result = await sendNotificationEmail({
      to: getNotificationCatchallEmail(),
      subject: crmResult?.request?.id
        ? `REEBS planning brief #${crmResult.request.id} from ${subjectName}`
        : `REEBS planning brief from ${subjectName}`,
      text,
      replyTo: email,
    });

    if (result?.skipped) {
      requestLogger.warn({
        eventName: "contact.email.skipped",
        reason: result.reason,
        contactRequestId: crmResult?.request?.id || null,
      }, "Contact form email notification skipped");
      return respond(event, 200, {
        ok: true,
        requestId: crmResult?.request?.id || null,
        customerId: crmResult?.customer?.id || null,
        emailSkipped: true,
        message: "Your planning brief was saved. We will reply within one business day.",
      });
    }

    return respond(event, 200, {
      ok: true,
      requestId: crmResult?.request?.id || null,
      customerId: crmResult?.customer?.id || null,
      message: "Your planning brief was sent. We will reply within one business day.",
    });
  } catch (error) {
    // The brief is already saved in the CRM, so the visitor is told it was received.
    // Answering with an error made them resend a request staff already have (CS-13).
    requestLogger.error({
      err: error,
      eventName: "contact.email.failed",
      contactRequestId: crmResult?.request?.id || null,
    }, "Contact form email failed");
    return respond(event, 200, {
      ok: true,
      requestId: crmResult?.request?.id || null,
      customerId: crmResult?.customer?.id || null,
      emailFailed: true,
      message: "Your planning brief was saved. We will reply within one business day.",
    });
  }
}
