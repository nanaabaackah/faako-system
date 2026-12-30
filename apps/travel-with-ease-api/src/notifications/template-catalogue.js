import {
  defaultEnquiryCopy,
  defaultInvitationCopy,
  enquiryTemplate,
  feedbackTemplate,
  overpaymentNoticeTemplate,
  invitationTemplate,
  proposalDeliveryTemplate,
  proposalVerificationTemplate,
  questionnaireInvitationTemplate,
  reviewNotificationTemplate,
  travelPackDeliveryTemplate,
} from "./enquiry-template.js";
import { SERVICE_OPTIONS } from "../enquiries/questionnaires/index.js";

export const generalTemplateSlug = "enquiry-acknowledgement";
export const packageTemplateSlug = "enquiry-package";
export const packageTemplatePattern = /^enquiry-package-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
// Enquiry acknowledgements share one shape. Their sent wording keeps working
// with production promotion, which copies these templates only.
const enquiryShape = Object.freeze({ group: "enquiries", editable: true, required: [],
  fields: ["subject", "heading", "message", "ctaLabel", "continuationCtaLabel"], variables: ["firstName", "customer", "trip", "service", "package"] });
const serviceOptions = SERVICE_OPTIONS.map(service => ({
  slug: "enquiry-service-" + service.id.replaceAll("_", "-"), label: service.title,
  automated: true, context: "service", serviceId: service.id, ...enquiryShape,
}));
const typeOptions = [
  { slug: "enquiry-gift", label: "Travel gift", automated: true, ...enquiryShape },
  { slug: "enquiry-group", label: "Group enquiry", automated: true, ...enquiryShape },
  { slug: "enquiry-celebration", label: "Celebration enquiry", automated: true, ...enquiryShape },
];
export const emailTemplateOptions = Object.freeze([
  { slug: generalTemplateSlug, label: "Enquiry acknowledgement", automated: true, ...enquiryShape },
  ...serviceOptions,
  { slug: packageTemplateSlug, label: "Package enquiry", automated: true, ...enquiryShape },
  ...typeOptions,
  { slug: "staff-invitation", label: "Staff invitation", automated: false, group: "administration", editable: true, required: [],
    fields: ["subject", "heading", "message", "ctaLabel"], variables: [] },
]);
const contextualCopy = message => Object.freeze({ ...defaultEnquiryCopy, message });
export const defaultTemplateCopies = Object.freeze({
  [generalTemplateSlug]: defaultEnquiryCopy,
  "staff-invitation": defaultInvitationCopy,
  ...Object.fromEntries(serviceOptions.map(option => [option.slug, contextualCopy("Thank you for asking about our " + option.label + ". We’d love to help with your {{trip}}.")])),
  [packageTemplateSlug]: contextualCopy("Thank you for asking about {{package}}. We’d love to help you plan it."),
  "enquiry-gift": contextualCopy("What a lovely idea to give someone a trip. We’d love to help you plan it."),
  "enquiry-group": contextualCopy("Thank you for getting in touch about your group’s {{trip}}. We’d love to help you all plan it."),
  "enquiry-celebration": contextualCopy("Thank you for thinking of us for your celebration. We’d love to help make your {{trip}} special."),
});
export function isTemplateSlug(slug) {
  return typeof slug === "string" && (Object.hasOwn(defaultTemplateCopies, slug) || packageTemplatePattern.test(slug));
}
export function packageTemplateOption(item) {
  const slug = "enquiry-package-" + item?.id;
  return packageTemplatePattern.test(slug) && typeof item.title === "string" && item.title.trim()
    ? { slug, label: item.title, automated: true, context: "package" } : null;
}
export function templateCandidates(enquiry = {}) {
  const details = enquiry.details || {};
  const candidates = [];
  if (enquiry.kind === "legacy_estimator") return [generalTemplateSlug];
  // One package template for every package; it names the package itself.
  if (packageTemplatePattern.test("enquiry-package-" + details.selectedPackageId) || details.entryType === "package" || enquiry.kind === "package") candidates.push(packageTemplateSlug);
  const service = serviceOptions.find(item => item.serviceId === details.selectedServiceId);
  if (details.entryType === "service" && service) candidates.push(service.slug);
  const types = { gift: "enquiry-gift", group: "enquiry-group", celebration: "enquiry-celebration" };
  const type = Object.hasOwn(types, details.enquiryType) ? types[details.enquiryType] : null;
  if (type) candidates.push(type);
  if (service) candidates.push(service.slug);
  return [...new Set([...candidates, generalTemplateSlug])];
}
export function defaultCopyForTemplate(slug) {
  return defaultTemplateCopies[slug] || (packageTemplatePattern.test(slug) ? defaultTemplateCopies[packageTemplateSlug] : undefined);
}
const sample = { name: "Sample traveller", destination: "Lisbon", startDate: "2027-02-12", endDate: "2027-02-19" };
const samplePortal = "https://portal.travelwitheasegh.com/?section=plans";
// Sample client emails for the CMS preview and test sends. Links point nowhere
// private; codes are obviously fake.
const transactionalPreviews = {
  "questionnaire-invitation": copy => questionnaireInvitationTemplate({ ...sample, copy, url: "https://travelwitheasegh.com/plan-your-trip", openUntil: "26 February 2027" }),
  "questionnaire-acknowledgement": copy => enquiryTemplate({ name: sample.name, copy, questionnaireSubmitted: true, context: { details: { destination: sample.destination, travelTimeframe: "2027-02-12 to 2027-02-19", travellers: 2 } } }),
  "proposal-client": copy => proposalDeliveryTemplate({ ...sample, copy, url: "https://travelwitheasegh.com/proposal", openUntil: "27 February 2027" }),
  "travel-pack-client": copy => travelPackDeliveryTemplate({ ...sample, copy, url: "https://travelwitheasegh.com/travel-pack", accessUntil: "19 March 2027" }),
  "proposal-verification": copy => proposalVerificationTemplate({ ...sample, copy, code: "123456" }),
  "travel-pack-verification": copy => proposalVerificationTemplate({ ...sample, copy, code: "123456", pack: true }),
  "feedback-request": copy => feedbackTemplate({ ...sample, kind: "request", copy, url: "https://travelwitheasegh.com/feedback", openUntil: "21 March 2027" }),
  "feedback-reminder": copy => feedbackTemplate({ ...sample, kind: "reminder", copy, url: "https://travelwitheasegh.com/feedback", openUntil: "21 March 2027" }),
  "feedback-thanks": copy => feedbackTemplate({ ...sample, kind: "thanks", copy, openUntil: "21 March 2027" }),
  "overpayment-client": copy => overpaymentNoticeTemplate({ ...sample, copy, paid: "GH₵2,500.00", credit: "GH₵500.00", fee: "GH₵2,000.00" }),
  "feedback-staff": () => feedbackTemplate({ kind: "staff", url: samplePortal, rating: 2, followUp: true }),
  "proposal-staff": () => proposalDeliveryTemplate({ staff: true, url: samplePortal }),
  "travel-pack-staff": () => travelPackDeliveryTemplate({ staff: true, url: samplePortal }),
  "staff-review": () => reviewNotificationTemplate({ heading: "Changes requested", message: "A client asked for changes to proposal TP-A1B2C3D4E5F6. Open it to read their response.", ctaUrl: samplePortal }),
};
export function renderEmailTemplate(slug, copy, packageLabel) {
  if (Object.hasOwn(transactionalPreviews, slug)) return transactionalPreviews[slug](copy);
  if (slug === "staff-invitation") return invitationTemplate({ copy });
  if (isTemplateSlug(slug)) return enquiryTemplate({ name: "Sample traveller", copy, continuation: true, context: { serviceTitle: serviceOptions.find(option => option.slug === slug)?.label || "Full Trip Planning", packageTitle: packageTemplatePattern.test(slug) || slug === packageTemplateSlug ? packageLabel || "Sample package" : "", details: { destination: "Lisbon", travelTimeframe: "2027-02-12 to 2027-02-19", travellers: 4 } } });
  throw new Error("Unknown email template.");
}
