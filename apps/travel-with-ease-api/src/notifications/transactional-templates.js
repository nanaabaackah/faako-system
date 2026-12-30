import { z } from "zod";

// Emails sent by proposals, travel packs, questionnaires and verification, and
// the staff alerts. Kept apart from the enquiry templates because production
// promotion copies only those. Links, codes, expiry dates and the small print
// are added by the system, so staff can edit the wording but never remove them.
export const templateGroups = Object.freeze([
  ["enquiries", "Enquiries"],
  ["questionnaires", "Questionnaires"],
  ["proposals", "Proposals"],
  ["packs", "Travel Packs"],
  ["verification", "Verification"],
  ["feedback", "Feedback"],
  ["administration", "Administration"],
]);

export const templateFieldLabels = Object.freeze({
  subject: "Subject",
  updatedSubject: "Subject when updated",
  heading: "Heading",
  message: "Message",
  updatedMessage: "Message when updated",
  ctaLabel: "Button label",
  continuationCtaLabel: "Questionnaire button label",
});

const client = (slug, label, group, fields, variables, required = []) =>
  Object.freeze({ slug, label, group, automated: true, editable: true, fields, variables, required });
const system = (slug, label, group) =>
  Object.freeze({ slug, label, group, automated: true, editable: false, fields: [], variables: [], required: [] });
const documentFields = ["subject", "updatedSubject", "heading", "message", "updatedMessage", "ctaLabel"];

export const transactionalTemplateOptions = Object.freeze([
  client("questionnaire-invitation", "Questionnaire invitation", "questionnaires", ["subject", "heading", "message", "ctaLabel"], ["firstName", "customer", "trip"]),
  client("questionnaire-acknowledgement", "Questionnaire received", "questionnaires", ["subject", "heading", "message", "ctaLabel"], ["firstName", "customer", "trip"]),
  client("proposal-client", "Proposal ready", "proposals", documentFields, ["firstName", "customer", "proposal"]),
  system("proposal-staff", "Proposal sent (staff alert)", "proposals"),
  client("travel-pack-client", "Travel pack ready", "packs", documentFields, ["firstName", "customer", "travelPack"]),
  system("travel-pack-staff", "Travel pack sent (staff alert)", "packs"),
  // Sent only when an Owner or Superadmin presses send in the payments panel.
  client("overpayment-client", "Overpayment received", "packs", ["subject", "heading", "message"], ["firstName", "customer", "trip", "paid", "credit", "fee"], ["credit"]),
  client("proposal-verification", "Proposal code", "verification", ["subject", "heading", "message"], ["firstName", "customer", "proposal", "code"], ["code"]),
  client("travel-pack-verification", "Travel pack code", "verification", ["subject", "heading", "message"], ["firstName", "customer", "travelPack", "code"], ["code"]),
  client("feedback-request", "Feedback request", "feedback", ["subject", "heading", "message", "ctaLabel"], ["firstName", "customer", "trip"]),
  client("feedback-reminder", "Feedback reminder", "feedback", ["subject", "heading", "message", "ctaLabel"], ["firstName", "customer", "trip"]),
  client("feedback-thanks", "Feedback thank-you", "feedback", ["subject", "heading", "message"], ["firstName", "customer", "trip"]),
  system("feedback-staff", "New feedback (staff alert)", "feedback"),
  system("enquiry-staff-notification", "New enquiry (staff alert)", "administration"),
  system("staff-review", "Reviews and client responses (staff alerts)", "administration"),
]);

// The wording sent before these became editable, unchanged.
export const transactionalDefaults = Object.freeze({
  // Sent from the CMS. The private link and its expiry date are added by the system.
  "questionnaire-invitation": Object.freeze({
    subject: "Your trip questionnaire, {{firstName}}",
    heading: "Tell us about your {{trip}}",
    message: "So we can plan your trip properly, please answer a few questions about it. It only takes a few minutes, and you can check your answers before you send them.",
    ctaLabel: "Open your questionnaire",
  }),
  "questionnaire-acknowledgement": Object.freeze({
    subject: "Your {{trip}}, {{firstName}}",
    heading: "Your {{trip}}",
    message: "Thank you, we have your trip details.",
    ctaLabel: "Visit Travel With Ease",
  }),
  "proposal-client": Object.freeze({
    subject: "Your {{proposal}}, {{firstName}}",
    updatedSubject: "Your updated {{proposal}}, {{firstName}}",
    heading: "Your {{proposal}}",
    message: "Your {{proposal}} is ready.",
    updatedMessage: "We’ve updated your {{proposal}}.",
    ctaLabel: "Open your proposal",
  }),
  "travel-pack-client": Object.freeze({
    subject: "Your {{travelPack}}, {{firstName}}",
    updatedSubject: "Your updated {{travelPack}}, {{firstName}}",
    heading: "Your {{travelPack}}",
    message: "Your {{travelPack}} is ready.",
    updatedMessage: "We’ve updated your {{travelPack}}.",
    ctaLabel: "Open your travel pack",
  }),
  // Approved by the owner, 29 December 2026. Sent from the CMS, never automatically.
  "overpayment-client": Object.freeze({
    subject: "Your planning fee for your {{trip}}",
    heading: "We received more than your planning fee",
    message: "Thank you for your payment for your {{trip}}. We received {{paid}}, which is {{credit}} more than your planning fee of {{fee}}. You can choose what happens to the difference: we can refund it to you, or keep it as credit towards your trip planning. Just reply to this email to tell us which you prefer. We won’t use the credit without your agreement.",
  }),
  "feedback-request": Object.freeze({
    subject: "How was your {{trip}}, {{firstName}}?",
    heading: "How was your {{trip}}?",
    message: "We hope you had a wonderful time. Would you tell us how it went? It takes about a minute, and every answer helps us plan better trips.",
    ctaLabel: "Share your feedback",
  }),
  "feedback-reminder": Object.freeze({
    subject: "A quick word about your {{trip}}, {{firstName}}",
    heading: "How was your {{trip}}?",
    message: "If you have a minute, we’d love to hear how your trip went. Your answer comes straight to me.",
    ctaLabel: "Share your feedback",
  }),
  "feedback-thanks": Object.freeze({
    subject: "Thank you, {{firstName}}",
    heading: "Thank you",
    message: "Thank you for telling us about your {{trip}}. I read every response, and it helps us plan better trips.",
  }),
  "proposal-verification": Object.freeze({
    subject: "Your verification code, {{firstName}}",
    heading: "Your code: {{code}}",
    message: "Use this code to open your {{proposal}}. It works once, for 10 minutes. Please don’t share it.",
  }),
  "travel-pack-verification": Object.freeze({
    subject: "Your verification code, {{firstName}}",
    heading: "Your code: {{code}}",
    message: "Use this code to open your {{travelPack}}. It works once, for 10 minutes. Please don’t share it.",
  }),
});

const optionBySlug = new Map(transactionalTemplateOptions.map(option => [option.slug, option]));
export const transactionalOption = slug => optionBySlug.get(slug) || null;
export const isTransactionalSlug = slug => optionBySlug.has(slug);
export const isEditableTransactionalSlug = slug => Boolean(optionBySlug.get(slug)?.editable);

const singleLine = max => z.string().trim().min(1).max(max)
  .refine(value => [...value].every(character => character.charCodeAt(0) >= 32), "Use a single line.");
const fieldSchemas = {
  subject: singleLine(160), updatedSubject: singleLine(160), heading: singleLine(160),
  message: z.string().trim().min(1).max(3000), updatedMessage: z.string().trim().min(1).max(3000),
  ctaLabel: singleLine(60),
};
const schemas = new Map(transactionalTemplateOptions.filter(option => option.editable).map(option => [option.slug,
  z.object(Object.fromEntries(option.fields.map(field => [field, fieldSchemas[field]]))).strict().superRefine((copy, context) => {
    for (const name of option.required) {
      // A code in the subject alone would show in notification previews and
      // leave the email itself without it.
      if (![copy.heading, copy.message].some(value => value?.includes(`{{${name}}}`))) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ["message"], message: `Keep {{${name}}} in the heading or message.` });
      }
    }
  })]));
export function transactionalCopySchema(slug) {
  const schema = schemas.get(slug);
  if (!schema) throw new Error("Unknown editable email template.");
  return schema;
}

// Saved copy if valid, otherwise today's default. An invalid stored row must
// never stop a code or link from being sent.
export function effectiveTransactionalCopy(slug, stored) {
  const parsed = stored ? schemas.get(slug)?.safeParse(stored) : null;
  return parsed?.success ? parsed.data : transactionalDefaults[slug];
}
export async function activeTransactionalCopy(db, organisationId, slug) {
  if (!isEditableTransactionalSlug(slug)) throw new Error("Unknown editable email template.");
  const { rows } = await db.query("SELECT active FROM twe.email_templates WHERE organisation_id=$1 AND slug=$2", [organisationId, slug]);
  return effectiveTransactionalCopy(slug, rows[0]?.active);
}
