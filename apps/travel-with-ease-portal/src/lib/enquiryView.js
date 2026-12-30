import { staffDate } from "./staffDates.js";
import { FLEXIBLE_TRAVEL_DATES, describeTravelDates } from "../../../travel-with-ease-api/src/enquiries/questionnaires/index.js";

const privateMetadata = new Set([
  "submissionId", "submissionFingerprint", "continuationSubmissionId",
  "continuationSubmissionFingerprint", "source", "sourcePath", "entryType",
  "manualFingerprint", "recordedBy", "intakeVersion", "intakeSnapshot",
]);
const initialFields = new Set(["enquiryType", "service", "destination", "travelTimeframe", "travellers", "budget", "notes"]);

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const isoRange = /^(\d{4}-\d{2}-\d{2})\s+(?:to|–|-)\s+(\d{4}-\d{2}-\d{2})$/;
// Staff read dates in the CMS format, never as stored ISO strings.
const readableValue = value => {
  const text = String(value ?? "").trim();
  if (isoDate.test(text)) return staffDate(text, text);
  if (text.startsWith(FLEXIBLE_TRAVEL_DATES)) {
    const flexible = describeTravelDates(text, (start, end) => `${staffDate(start, start)} – ${staffDate(end, end)}`, date => staffDate(date, date));
    if (flexible) return flexible;
  }
  const range = text.match(isoRange);
  return range ? `${staffDate(range[1], range[1])} – ${staffDate(range[2], range[2])}` : text;
};
export const formatEnquiryAnswer = (value) => Array.isArray(value) ? value.map(readableValue).join(" · ") : readableValue(value);

// Older enquiries stored labels as keys ("TravelTimeframe", "Enquiry_Category").
const knownLabels = { traveltimeframe: "Travel dates", enquirytype: "Enquiry type", enquirycategory: "Enquiry category", sourcepage: "Source page" };
export function enquiryFieldLabel(key) {
  const words = String(key).replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim();
  const known = knownLabels[words.replaceAll(" ", "").toLowerCase()];
  if (known) return known;
  return words ? words[0].toUpperCase() + words.slice(1).toLowerCase() : "";
}
// Stored option values such as "general" read as "General".
export const displayValue = value => { const text = String(value ?? ""); return text && text === text.toLowerCase() ? text[0].toUpperCase() + text.slice(1) : text; };

export function enquiryAnswerSections(details = {}) {
  const snapshots = details.questionSnapshots || {};
  const answers = details.answers || {};
  const groups = new Map();
  for (const id of details.applicableQuestionIds || Object.keys(answers)) {
    if (answers[id] === undefined || ["476632894", "1078451195", "214964047"].includes(id)) continue;
    const snapshot = snapshots[id] || { label: `Question ${id}`, sectionTitle: "Questionnaire answers" };
    const title = snapshot.sectionTitle || "Questionnaire answers";
    if (!groups.has(title)) groups.set(title, []);
    groups.get(title).push({ id, label: snapshot.label, value: answers[id] });
  }
  return [...groups.entries()].map(([title, items]) => ({ title, items }));
}

export function legacyEnquiryFields(details = {}) {
  return Object.entries(details).filter(([key, value]) => !privateMetadata.has(key) && value !== null && typeof value !== "object");
}

export function initialEnquiryFields(details = {}) {
  return Object.entries(details).filter(([key, value]) => initialFields.has(key) && value !== null && value !== "");
}

export function versionedIntakeFields(details = {}) {
  const snapshot = details.intakeSnapshot;
  if (!snapshot) return [];
  return [
    ...(snapshot.core || []).filter(field => initialFields.has(field.id) && details[field.id] != null && details[field.id] !== "")
      .map(field => ({ id: field.id, label: field.label, value: field.selectedOption?.label || details[field.id] })),
    ...(snapshot.additional || []).map(field => ({
      id: field.id, label: field.label, value: Array.isArray(field.options) && field.options.length ? field.options.map(option => option.label) : field.answer,
    })),
  ];
}
