import { Router } from "express";
import { z } from "zod";
import { createErrorResponse, createSuccessResponse } from "@faako/api-contracts";
import { hasPermission } from "../auth/permissions.js";

const querySchema = z.string().trim().min(2).max(80);

const catalogue = Object.freeze([
  ["Overview", "Workspace summary and recent work", "overview", {}, null, "Pages"],
  ["All enquiries", "Traveller enquiries and follow-up status", "enquiries", {}, "enquiries.read", "Records"],
  ["Enquiry forms", "Edit the website enquiry form for trip, gift, group and celebration enquiries", "forms", {}, "content.write", "Pages"],
  ["Detailed questionnaire", "Edit the trip-planning questionnaire", "questionnaire", {}, "content.write", "Pages"],
  ["Website content", "Edit website pages and their content", "content", {}, "content.read", "Pages"],
  ["Homepage", "Edit homepage content and imagery", "content", { page: "home" }, "content.read", "Pages"],
  ["Packages page", "Edit package listings and package details", "content", { page: "packages" }, "content.read", "Pages"],
  ["Services page", "Edit services and service details", "content", { page: "services" }, "content.read", "Pages"],
  ["About page", "Edit the About Travel With Ease page", "content", { page: "about" }, "content.read", "Pages"],
  ["Journal", "Edit travel journal articles", "content", { page: "journal" }, "content.read", "Pages"],
  ["Contact page", "Edit contact details and calls to action", "content", { page: "contact" }, "content.read", "Pages"],
  ["Brand & appearance", "Manage website logos, colours and shared imagery", "appearance", {}, "content.read", "Settings"],
  ["Media library", "Upload and manage website images", "media", {}, "media.read", "Records"],
  ["Email templates", "Edit and test customer email templates for trip, gift, group and celebration enquiries", "templates", {}, "templates.draft", "Pages"],
  ["Staff access", "Search and manage workspace staff", "staff", {}, "staff.manage", "Settings"],
  ["Workspace activity", "Review business activity history", "activity", {}, "audit.business.read", "Records"],
  ["System administration", "Review protected system status", "system", {}, "system.read", "Settings", "platform_admin"],
  ["My profile", "Update your name and private profile photograph", "settings", { pane: "profile" }, null, "Settings"],
  ["Account settings", "Review your verified email, role and workspace", "settings", { pane: "account" }, null, "Settings"],
  ["Appearance", "Choose light, dark or device theme", "settings", { pane: "appearance" }, null, "Settings"],
  ["Sign-in and security", "Review sessions and sign-out controls", "settings", { pane: "security" }, null, "Settings"],
]);

const normalize = value => String(value || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
const distance = (left, right) => {
  if (left === right) return 0;
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const prior = previous[j];
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
      diagonal = prior;
    }
  }
  return previous[right.length];
};
const fuzzyMatch = (query, value) => {
  const term = normalize(query);
  const text = normalize(value);
  if (term.length < 2) return false;
  if (text.includes(term)) return true;
  const needles = term.split(" ");
  const words = text.split(" ");
  return needles.every(needle => words.some(word => word.startsWith(needle) ||
    (needle.length >= 4 && Math.abs(word.length - needle.length) <= 1 && distance(needle, word) <= 1)));
};

function allowedCatalogue(actor, organisationId) {
  return catalogue.filter(([, , , , permission, , role]) =>
    actor?.id && actor.organisationId === organisationId && (!permission || hasPermission(actor, permission, organisationId)) && (!role || actor.role === role))
    .map(([title, description, section, destination, , group]) => ({ title, description, section, destination, group }));
}
const score = (query, item) => {
  const term = normalize(query), title = normalize(item.title);
  return title === term ? 0 : title.startsWith(term) ? 1 : title.includes(term) ? 2 : fuzzyMatch(query, title) ? 3 : 4;
};
export function searchCatalogue(query, actor, organisationId = actor?.organisationId) {
  return allowedCatalogue(actor, organisationId)
    .filter(item => fuzzyMatch(query, `${item.title} ${item.description}`))
    .sort((left, right) => score(query, left) - score(query, right));
}

export function portalSearchRoutes({ pool, organisationId }) {
  if (!pool || !organisationId) throw new Error("Portal search requires tenant-scoped storage.");
  const router = Router();
  router.get("/", async (req, res, next) => {
    const parsed = querySchema.safeParse(req.query.q);
    if (!parsed.success) return res.status(400).json(createErrorResponse({
      code: "validation_error", message: "Enter at least two characters to search.",
    }, { requestId: req.requestId }));
    const query = parsed.data;
    try {
      const results = searchCatalogue(query, req.staff, organisationId);
      if (hasPermission(req.staff, "enquiries.read", organisationId)) {
        const { rows } = await pool.query(
          `SELECT id, status, contact->>'name' AS contact_name,
                  details->>'enquiryType' AS enquiry_type
           FROM twe.enquiries WHERE organisation_id=$1
           ORDER BY (strpos(lower(coalesce(contact->>'name','') || ' ' || id::text || ' ' || coalesce(details->>'enquiryType','')),lower($2)) > 0) DESC,
                    updated_at DESC, id DESC LIMIT 100`,
          [organisationId, query],
        );
        results.push(...rows.filter(row => fuzzyMatch(query, `${row.contact_name || ""} ${row.id} ${row.enquiry_type || ""}`)).slice(0, 6).map(row => ({
          title: row.contact_name || "Traveller enquiry",
          description: `${String(row.status || "new").replaceAll("_", " ")} ${row.enquiry_type ? `${row.enquiry_type} ` : ""}enquiry`,
          section: "enquiries", destination: { enquiryId: row.id }, group: "Records",
        })));
      }
      if (hasPermission(req.staff, "media.read", organisationId)) {
        const { rows } = await pool.query(
          `SELECT id, alt_text FROM twe.media
           WHERE organisation_id=$1 AND archived_at IS NULL
           ORDER BY (strpos(lower(alt_text),lower($2)) > 0) DESC, created_at DESC, id DESC LIMIT 100`,
          [organisationId, query],
        );
        results.push(...rows.filter(row => fuzzyMatch(query, row.alt_text)).slice(0, 6).map(row => ({
          title: row.alt_text, description: "Image in the private media library",
          section: "media", destination: { mediaId: row.id, mediaTitle: row.alt_text }, group: "Records",
        })));
      }
      const items = results.sort((left, right) => score(query, left) - score(query, right)).slice(0, 18);
      const alternatives = items.length ? [] : allowedCatalogue(req.staff, organisationId)
        .filter(item => ["All enquiries", "Website content", "Media library", "Account settings"].includes(item.title)).slice(0, 4);
      return res.json(createSuccessResponse({ items, alternatives }, { requestId: req.requestId }));
    } catch (error) { return next(error); }
  });
  return router;
}
