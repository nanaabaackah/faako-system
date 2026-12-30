import { websiteSectionOrder } from "./websiteSections.js";

// Map only already-authorised destinations. This never grants permissions.
export const portalGroupLabels = Object.freeze({
  travel: "Travel Management",
  website: "Website Management",
  administration: "Administration",
});
const definitions = [
  ["overview", "Overview", "overview", [["overview", "Overview"]], "travel"],
  ["enquiries", "Enquiries", "enquiries", [["enquiries", "All enquiries"], ["forms", "Enquiry forms"], ["questionnaire", "Detailed questionnaire"]], "travel"],
  ["travel-plans", "Travel Plans", "travel-plans", [["plans", "Proposals"], ["packs", "Travel Packs"]], "travel"],
  ["feedback", "Feedback & Reviews", "feedback", [["feedback", "Feedback & Reviews"]], "travel"],
  ["content", "Pages", "content", [["content", "Content"]], "website"],
  ["appearance", "Brand & Assets", "appearance", [["appearance", "Brand & Assets"]], "website"],
  ["media", "Media library", "media", [["media", "Media library"]], "website"],
  ["communications", "Email templates", "templates", [["templates", "Email templates"]], "website"],
  ["staff", "Staff access", "staff", [["staff", "Staff access"]], "administration"],
  ["activity", "Activity", "activity", [["activity", "Activity"]], "administration"],
  ["system", "System", "system", [["system", "System administration"]], "administration"],
];
const groupBySection = new Map(definitions.flatMap(([, , , children, group]) => children.map(([id]) => [id, group])));
// The group a destination belongs to, for the phone menu headings.
export const portalGroupFor = id => groupBySection.get(id) || null;
export function getPortalModules(navigation) {
  const allowed = new Set(navigation.map(([id]) => id));
  return definitions.map(([id,label,iconKey,children,group]) => ({
    id, label, iconKey, group, path: "/" + id,
    children: children.filter(([childId]) => allowed.has(childId)).flatMap(([childId,childLabel]) => childId === "content"
      ? websiteSectionOrder.filter(page => page !== "site-appearance").map(page => ({ id: "content", page, label: page === "faqs" ? "FAQs" : page.split("-").map(word => word[0].toUpperCase() + word.slice(1)).join(" ") }))
      : [{ id: childId, label: childLabel }]),
  })).filter(module => module.children.length);
}
