import { websiteSectionOrder } from "./websiteSections.js";

// Map only already-authorised destinations. This never grants permissions.
const definitions = [
  ["overview", "Overview", "overview", [["overview", "Overview"]]],
  ["enquiries", "Enquiries", "enquiries", [["enquiries", "All enquiries"], ["forms", "Enquiry forms"], ["questionnaire", "Detailed questionnaire"]]],
  ["travel-plans", "Travel Plans", "plans", [["plans", "Proposals"], ["packs", "Travel Packs"]]],
  ["content", "Content", "content", [["content", "Content"]]],
  ["appearance", "Brand & Assets", "appearance", [["appearance", "Brand & Assets"]]],
  ["media", "Media", "media", [["media", "Media library"]]],
  ["communications", "Communications", "templates", [["templates", "Email templates"]]],
  ["administration", "Administration", "staff", [["staff", "Staff access"], ["activity", "Activity"], ["system", "System administration"]]],
];
export function getPortalModules(navigation) {
  const allowed = new Set(navigation.map(([id]) => id));
  return definitions.map(([id,label,iconKey,children]) => ({
    id, label, iconKey, path: "/" + id,
    children: children.filter(([childId]) => allowed.has(childId)).flatMap(([childId,childLabel]) => childId === "content"
      ? websiteSectionOrder.filter(page => page !== "site-appearance").map(page => ({ id: "content", page, label: page === "faqs" ? "FAQs" : page.split("-").map(word => word[0].toUpperCase() + word.slice(1)).join(" ") }))
      : [{ id: childId, label: childLabel }]),
  })).filter(module => module.children.length);
}
