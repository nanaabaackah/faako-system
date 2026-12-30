import { z } from "zod";
import { validateEnvironment } from "../config.js";
import { enquiryTemplate } from "./enquiry-template.js";
import { transactionalDefaults } from "./transactional-templates.js";
import { renderEmailTemplate } from "./template-catalogue.js";

const email = z.string().trim().email().max(254);
const uuid = z.string().uuid();
const testMailbox = "testing@travelwitheasegh.com";
const staffMailbox = "notifications@travelwitheasegh.com";
function readSender(value) {
  const sender = String(value).trim();
  if (/[\r\n]/.test(sender)) throw new Error("Invalid notification sender.");
  const named = sender.match(/^([^<>]{1,100}) <([^<>]+)>$/);
  email.parse(named ? named[2] : sender);
  return sender;
}
export function readNotificationConfig(env = process.env) {
  const names = ["TWE_RESEND_API_KEY", "TWE_EMAIL_FROM"];
  if (!names.some((name) => env[name])) return null;
  if (names.some((name) => !env[name]))
    throw new Error("Notification configuration is incomplete.");
  const environment = validateEnvironment(
    env.APP_ENV || "development",
    env.NODE_ENV,
  );
  const from = readSender(env.TWE_EMAIL_FROM);
  const portalOrigin = env.TWE_PORTAL_ORIGIN || (["development", "test"].includes(environment) ? "http://localhost:5188" : "");
  let portal;
  try { portal = new URL(portalOrigin); } catch { throw new Error("TWE_PORTAL_ORIGIN must be an exact portal origin."); }
  const local = ["development", "test"].includes(environment) && ["localhost", "127.0.0.1"].includes(portal.hostname);
  if (portal.origin !== portalOrigin || (portal.protocol !== "https:" && !(local && portal.protocol === "http:")) || portal.username || portal.password) {
    throw new Error("TWE_PORTAL_ORIGIN must be an exact HTTPS portal origin.");
  }
  const publicOrigin = environment === "production" ? "https://travelwitheasegh.com" : "https://staging.travelwitheasegh.com";
  return Object.freeze({ environment, apiKey: env.TWE_RESEND_API_KEY, from, portalOrigin: portal.origin, publicOrigin });
}

// Internal notice contains only an enquiry reference, not contact details,
// itinerary answers, or the customer's private questionnaire capability.
export function staffNotification(config, enquiryId, { legacy = false } = {}) {
  const reference = uuid.parse(enquiryId).slice(0, 8).toUpperCase();
  const subject = "Travel With Ease — new enquiry " + reference;
  const enquiryUrl = new URL(`/?section=enquiries&enquiryId=${encodeURIComponent(enquiryId)}`, config.portalOrigin).href;
  const message = "A new enquiry has been received. Reference: " + reference + ". Sign in to the Travel With Ease staff workspace to review it.\n\nView enquiry: " + enquiryUrl;
  // Keep the original markup as an exact legacy allowlist entry for pinned
  // outbox jobs. Never rewrite a provider payload under its existing key.
  const originalHtml = '<!doctype html><html lang="en"><body style="margin:0;background:#f4ede3;color:#010c33;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fff"><tr><td style="padding:24px;background:#010c33"><img src="' + config.publicOrigin + '/brand/Primary%20gold.png" width="208" alt="Travel With Ease" style="display:block;max-width:100%;height:auto;border:0"></td></tr><tr><td style="padding:32px 24px;border-top:4px solid #d8b56a"><h1 style="margin:0 0 18px;font-size:24px">New enquiry</h1><p style="font-size:16px;line-height:1.65">A new enquiry has been received. Reference: <strong>' + reference + '</strong>.</p><p style="margin:28px 0 0"><a href="' + enquiryUrl + '" style="display:inline-block;padding:14px 20px;background:#010c33;color:#fff;text-decoration:none;font-weight:bold">View enquiry</a></p><p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#656874">Sign in with your approved staff identity. This link does not bypass workspace access controls.</p></td></tr></table></td></tr></table></body></html>';
  const html = legacy ? originalHtml : originalHtml
    .replace('<html lang="en"><body', '<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>New enquiry</title></head><body')
    .replace('padding:24px;background:#010c33', 'padding:28px;background:#010c33')
    .replace('display:block;max-width:100%;height:auto;border:0', 'display:block;width:208px;max-width:100%;height:auto;border:0;color:#d8b56a')
    .replace('font-size:24px">New enquiry', 'font-size:26px;line-height:1.3">New enquiry');
  return {
    from: config.from,
    to: [config.environment === "production" ? staffMailbox : testMailbox],
    subject, text: message,
    html,
  };
}

function validMessage(payload, from) {
  return payload && payload.from === from && Array.isArray(payload.to) &&
    payload.to.length === 1 && email.safeParse(payload.to[0]).success &&
    Object.keys(payload).length === 5 &&
    Object.keys(payload).every(key => ["from", "to", "subject", "text", "html"].includes(key)) &&
    ["subject", "text", "html"].every(key => typeof payload[key] === "string" && payload[key].length > 0);
}

export class ResendSender {
  constructor(config, fetcher = fetch, templateCopy, continuationLinks = null) {
    this.config = config;
    this.fetcher = fetcher;
    this.templateCopy = templateCopy;
    this.continuationLinks = continuationLinks;
  }
  async preparePayload(enquiry, client) {
    if (typeof this.templateCopy !== "function") return this.payload(enquiry);
    let resolved;
    try { resolved = await this.templateCopy(enquiry, client); }
    catch { throw Object.assign(new Error("Template lookup failed."), { code: "template_lookup_failed" }); }
    return this.payload(enquiry, resolved);
  }
  payload(enquiry = {}, { test = false, copy = this.templateCopy, context = {} } = {}) {
    const production = this.config.environment === "production";
    const contact = enquiry.contact || enquiry;
    const questionnaireSubmitted = enquiry.notificationEvent === "questionnaire_submitted";
    // Without the template service, the questionnaire email keeps its default wording.
    if (questionnaireSubmitted && (!copy || copy === this.templateCopy)) copy = transactionalDefaults["questionnaire-acknowledgement"];
    const continuation = !test && !questionnaireSubmitted && enquiry.id && enquiry.kind !== "legacy_estimator" && this.continuationLinks
      ? this.continuationLinks.issue(enquiry.id, enquiry.createdAt)
      : null;
    return {
      from: this.config.from,
      to: [production ? email.parse(contact.email) : testMailbox],
      ...enquiryTemplate({
        name: typeof contact.name === "string" ? contact.name : "",
        test,
        copy,
        context: { ...context, details: enquiry.details, reference: enquiry.id },
        continuation: Boolean(continuation),
        questionnaireSubmitted,
        ...(continuation ? { ctaUrl: continuation.url } : {}),
      }),
      ...(!test && enquiry.id && !questionnaireSubmitted ? { staff: staffNotification(this.config, enquiry.id) } : {}),
    };
  }
  async sendTemplateTest(slug, copy, attemptId, packageLabel) {
    if (!["staging", "production"].includes(this.config.environment)) throw new Error("test_delivery_unavailable");
    const rendered = renderEmailTemplate(slug, copy, packageLabel);
    const payload = {
      from: this.config.from, to: [testMailbox],
      subject: "[TEST] " + rendered.subject,
      text: "TEST EMAIL — sample data only. No enquiry or invitation was created.\n\n" + rendered.text,
      html: rendered.html.replace(/(<body[^>]*>)/i, '$1<p style="padding:12px;text-align:center;background:#f4ede3;color:#010c33;font-family:Arial,sans-serif">TEST EMAIL — sample data only</p>'),
    };
    if (!validMessage(payload, this.config.from)) throw new Error("test_delivery_invalid");
    return this.sendMessage(payload, `twe-template-test-${this.config.environment}-${uuid.parse(attemptId)}`);
  }
  async sendMessage(payload, key) {
    // Enforce the environment boundary at the final transport, including new
    // callers that do not use the enquiry-specific payload builder.
    if (!["development", "test", "staging", "production"].includes(this.config.environment) ||
      !validMessage(payload, this.config.from) ||
      (this.config.environment !== "production" && payload.to[0] !== testMailbox))
      throw new Error("delivery_configuration_changed");
    const response = await this.fetcher("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error("provider_rejected");
    const result = await response.json();
    if (
      typeof result.id !== "string" ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(result.id)
    )
      throw new Error("invalid_provider_response");
    return result.id;
  }
  async send(job) {
    const payload = job.delivery_payload;
    const production = this.config.environment === "production";
    // Never resend an old pinned CC payload under a modified provider request.
    // Such a request may already have been accepted before the rollout.
    if (payload && Object.hasOwn(payload, "cc")) throw new Error("legacy_cc_review_required");
    const { staff, ...customer } = payload || {};
    if (!validMessage(customer, this.config.from) ||
      (!production && customer.to[0] !== testMailbox) ||
      (production && job.enquiry_id && !staff && job.event_type !== "questionnaire_submitted"))
      throw new Error("delivery_configuration_changed");
    if (staff) {
      if (!uuid.safeParse(job.enquiry_id).success || !validMessage(staff, this.config.from))
        throw new Error("delivery_configuration_changed");
      const expected = staffNotification(this.config, job.enquiry_id);
      const legacy = staffNotification(this.config, job.enquiry_id, { legacy: true });
      if (staff.to[0] !== expected.to[0] || staff.subject !== expected.subject ||
        staff.text !== expected.text || (staff.html !== expected.html && staff.html !== legacy.html))
        throw new Error("delivery_configuration_changed");
    }
    // Both messages are pinned in the existing durable outbox. Preserve the
    // customer idempotency key and use a distinct staff key; retries of a
    // partially accepted pair cannot duplicate the earlier accepted message.
    const key = `twe-${this.config.environment}-${job.id}`;
    // Explicit field order is stable even after a jsonb round trip.
    const message = ({ from, to, subject, text, html }) => ({ from, to, subject, text, html });
    const providerId = await this.sendMessage(message(customer), key);
    const staffProviderId = staff ? await this.sendMessage(message(staff), key + "-staff") : null;
    return { customer: providerId, staff: staffProviderId };
  }
}
