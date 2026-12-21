const day = 24 * 60 * 60 * 1000;
const isoDate = value => value.toISOString().slice(0, 10);

export const travelPlanSectionOptions = [
  ["overview", "Overview", "editorial"],
  ["flights", "Flights", "tickets"],
  ["accommodation", "Accommodation", "feature_grid"],
  ["itinerary", "Itinerary", "timeline"],
  ["budget", "Budget", "comparison"],
  ["dining", "Dining", "split"],
  ["transportation", "Transportation", "feature_grid"],
  ["recommendations", "Recommendations", "feature_grid"],
  ["inclusions", "Includes & excludes", "checklist"],
  ["requirements", "Travel requirements", "checklist"],
  ["packing", "Packing list", "checklist"],
  ["safety", "Safety & emergency", "classic"],
  ["essentials", "Know before you go", "feature_grid"],
  ["spending", "Trip budget", "classic"],
  ["documents", "Documents", "classic"],
];

// The trip budget (estimated vs actual) is never shown in a proposal.
const packOnlySections = new Set(["spending"]);
export const travelPlanSectionOptionsFor = stage => travelPlanSectionOptions.filter(([type]) => stage === "pack" || !packOnlySections.has(type));

export const formatTravelPlanLabel = value => String(value || "").replaceAll("_", " ").replace(/^./, character => character.toUpperCase());

// Same rule as the API: any open change request outranks the group status.
export const travelPlanStatus = plan => plan.changes_requested && ["sent", "viewed", "declined"].includes(plan.status) ? "changes_requested" : plan.status;

export function getTravelPlanLayouts(type) {
  const preferred = travelPlanSectionOptions.find(([value]) => value === type)?.[2];
  return [...new Set(["editorial", "classic", "immersive", preferred].filter(Boolean))];
}

const textCollection = () => ({ items: [] });

export function createTravelPlanSection(type, tripStartDate, currency = "GHS") {
  const option = travelPlanSectionOptions.find(([value]) => value === type);
  if (!option) throw new Error("Unsupported travel plan section.");
  const [sectionType, title, layout] = option;
  const content = {
    overview: { summary: "Add a concise introduction to the trip.", highlights: [] },
    flights: { items: [] },
    accommodation: { items: [] },
    itinerary: { days: [{ id: crypto.randomUUID(), day: 1, date: tripStartDate, title: "Arrival day", summary: "", experiences: [], media: [] }] },
    budget: { currency, basis: "per_person", options: [{ id: crypto.randomUUID(), name: "Package option", description: "", recommended: true, lines: [{ id: crypto.randomUUID(), label: "Package", amountMinor: 0, quantity: 1 }] }] },
    dining: textCollection(),
    transportation: textCollection(),
    recommendations: textCollection(),
    inclusions: { included: [], excluded: [] },
    requirements: { groups: [] },
    packing: { groups: [] },
    safety: { emergency: [], guidance: [] },
    essentials: { items: [] },
    spending: { currency, items: [] },
    documents: { items: [] },
  }[sectionType];
  return { id: crypto.randomUUID(), type: sectionType, title, visible: true, layout, content };
}

// Preserve existing sections, order and content. Add missing supported types only.
export function addMissingTravelPlanSections(body, { stage = "pack" } = {}) {
  const present = new Set(body.sections.map(section => section.type));
  const missing = travelPlanSectionOptionsFor(stage).filter(([type]) => !present.has(type));
  const available = 80 - body.sections.length;
  if (!missing.length || missing.length > available) return body;
  return {
    ...body,
    sections: [...body.sections, ...missing.map(([type]) => createTravelPlanSection(type, body.trip.startDate, body.trip.currency))],
  };
}

export function createTravelPlanDraft({ start = new Date(), durationDays = 6 } = {}) {
  const startDate = isoDate(start);
  const endDate = isoDate(new Date(start.getTime() + Math.max(0, durationDays - 1) * day));
  return {
    schemaVersion: 1,
    trip: { title: "New travel plan", destination: "Destination", startDate, endDate, currency: "GHS", travellerLabel: "" },
    cover: { layout: "editorial", headline: "Your journey begins here", subheading: "", heroMediaId: null },
    sections: [createTravelPlanSection("overview", startDate)],
    closing: { visible: true, heading: "Ready when you are", message: "We look forward to planning this journey with you.", actionLabel: "Confirm this plan", action: "confirm", mediaId: null },
  };
}

function travelPlanDate(value) {
  if (value instanceof Date) return Number.isFinite(value.valueOf()) ? value : null;
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  if (!normalized) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(normalized)
    ? new Date(`${normalized}T00:00:00Z`)
    : new Date(normalized);
  return Number.isFinite(date.valueOf()) ? date : null;
}

export function formatTravelPlanDate(value) {
  const date = travelPlanDate(value);
  if (!date) return "Dates to be confirmed";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

export function formatTravelPlanDateRange(startValue, endValue) {
  const start = travelPlanDate(startValue);
  const end = travelPlanDate(endValue);
  if (!start || !end || end.valueOf() < start.valueOf()) return "Dates to be confirmed";
  const day = value => new Intl.DateTimeFormat("en-GB", { day: "numeric", timeZone: "UTC" }).format(value);
  const monthYear = value => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(value);
  if (start.getUTCFullYear() === end.getUTCFullYear() && start.getUTCMonth() === end.getUTCMonth()) {
    return start.getUTCDate() === end.getUTCDate()
      ? `${day(start)} ${monthYear(start)}`
      : `${day(start)}–${day(end)} ${monthYear(end)}`;
  }
  const startLabel = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    ...(start.getUTCFullYear() === end.getUTCFullYear() ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(start);
  const endLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(end);
  return `${startLabel}–${endLabel}`;
}

export function formatTravelPlanMoney(amountMinor, currency = "GHS") {
  if (!/^[A-Z]{3}$/.test(currency) || !Number.isSafeInteger(amountMinor) || amountMinor < 0) return "Check pricing";
  return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amountMinor / 100);
}
