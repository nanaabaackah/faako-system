import { z } from "zod";
import { countryCodes, destinationsHeadline, isTimeZone, matchesTimeZone } from "@faako/validation";

const boundedText = (maximum) => z.string().trim().min(1).max(maximum);
const optionalText = (maximum) => z.string().trim().max(maximum).optional();
export const MAX_FLIGHT_SEATS = 100;
const id = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}, "Use a valid calendar date.");
const currency = z.string().regex(/^[A-Z]{3}$/);
const minorUnits = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const textList = (items, maximum) => z.array(boundedText(maximum)).max(items).optional();
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour time such as 14:00.").optional();
const fact = z.object({ id, label: boundedText(80), value: boundedText(300) }).strict();
const layout = z.enum(["editorial", "classic", "immersive", "image_text", "feature_grid", "gallery", "timeline", "comparison", "checklist", "tickets", "split"]);

const sectionBase = z.object({
  id,
  title: boundedText(120),
  visible: z.boolean().default(true),
  layout,
  clientNotes: optionalText(4_000),
  // Short line under the section in the pack contents, e.g. "Customised for Accra · dry season".
  summary: optionalText(240),
}).strict();

const textItem = z.object({ id, heading: boundedText(120), text: optionalText(2_000) }).strict();
const mediaItem = z.object({ mediaId: id, alt: boundedText(500), caption: optionalText(500) }).strict();
const locationDateTime = z.object({
  location: boundedText(160), dateTime: z.string().datetime({ offset: true }),
  code: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter airport code.").optional(), terminal: optionalText(40),
  // IANA zone of the airport. Older revisions have none; their times are
  // clock times without a confirmed zone and are never converted.
  timeZone: z.string().max(64).refine(isTimeZone, "Choose a valid time zone.").optional(),
}).strict().superRefine((place, context) => {
  if (place.timeZone && isTimeZone(place.timeZone) && !matchesTimeZone(place.dateTime, place.timeZone)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["dateTime"], message: "This time does not exist in the selected time zone. Check the date and time." });
});

const overviewSection = sectionBase.extend({
  type: z.literal("overview"),
  content: z.object({ summary: boundedText(4_000), highlights: z.array(boundedText(240)).max(20).default([]) }).strict(),
}).strict();

const flightsSection = sectionBase.extend({
  type: z.literal("flights"),
  content: z.object({ items: z.array(z.object({
    // carrierCode is the IATA code of an airline chosen from the list; typed
    // airlines and flights saved before the list existed have none.
    id, carrier: boundedText(120), carrierCode: z.string().regex(/^[A-Z0-9]{2}$/).optional(), flightNumber: optionalText(30), departure: locationDateTime,
    arrival: locationDateTime, cabin: optionalText(80), bookingReference: optionalText(80), notes: optionalText(1_000), clientNotes: optionalText(1_000),
    direction: z.enum(["outbound", "return", "connection", "internal"]).optional(), seat: optionalText(80),
    // One seat per traveller for group trips. Older flights keep the single seat.
    seats: z.array(z.string().trim().max(80)).max(MAX_FLIGHT_SEATS).optional(), stops: optionalText(200),
    cabinBaggage: optionalText(200), holdBaggage: optionalText(200), checkIn: optionalText(200), policies: textList(20, 300),
    // Booking references stay private unless staff choose to show one in the pack.
    showBookingReference: z.boolean().optional(),
  }).strict()).max(40) }).strict(),
}).strict();

const accommodationSection = sectionBase.extend({
  type: z.literal("accommodation"),
  content: z.object({ items: z.array(z.object({
    id, name: boundedText(160), location: boundedText(200), checkIn: isoDate, checkOut: isoDate,
    room: optionalText(120), bookingReference: optionalText(80), notes: optionalText(2_000), clientNotes: optionalText(2_000), media: z.array(mediaItem).max(12).default([]),
    checkInTime: clockTime, checkOutTime: clockTime, inclusions: textList(20, 200), phone: optionalText(60),
    email: z.string().trim().email().max(254).optional(), directionsUrl: z.string().trim().url().max(500).refine(value => value.startsWith("https://"), "Use an https link.").optional(),
    arrivalTransfer: optionalText(1_000), showBookingReference: z.boolean().optional(),
  }).strict()).max(30) }).strict(),
}).strict();

const itinerarySection = sectionBase.extend({
  type: z.literal("itinerary"),
  content: z.object({ days: z.array(z.object({
    id, day: z.number().int().min(0).max(366), date: isoDate, title: boundedText(160), summary: optionalText(2_000), city: optionalText(120),
    clientNotes: optionalText(2_000), experiences: z.array(textItem.extend({ time: optionalText(80), pickup: optionalText(200), estimatedCost: optionalText(120), clientNotes: optionalText(1_000) }).strict()).max(30).default([]), media: z.array(mediaItem).max(20).default([]),
  }).strict()).min(1).max(366) }).strict(),
}).strict();

const pricingLine = z.object({ id, label: boundedText(160), amountMinor: minorUnits, quantity: z.number().int().min(1).max(10_000).default(1) }).strict();
const pricingOption = z.object({
  id, name: boundedText(120), description: optionalText(1_000), recommended: z.boolean().default(false),
  lines: z.array(pricingLine).min(1).max(100), totalMinor: minorUnits.optional(),
}).strict().transform((option) => ({
  ...option,
  totalMinor: option.lines.reduce((total, line) => total + (line.amountMinor * line.quantity), 0),
}));
const budgetSection = sectionBase.extend({
  type: z.literal("budget"),
  content: z.object({ currency, basis: z.enum(["per_person", "per_group", "per_room"]), options: z.array(pricingOption).min(1).max(12), notes: optionalText(2_000) }).strict(),
}).strict();

const entrySection = (type, extra = {}) => sectionBase.extend({
  type: z.literal(type),
  content: z.object({ items: z.array(textItem.extend({ media: z.array(mediaItem).max(12).default([]), ...extra }).strict()).max(100) }).strict(),
}).strict();
const diningFields = { cuisine: optionalText(80), priceLevel: z.number().int().min(1).max(4).optional() };

// "Know before you go": currency, language, time zone, power, tipping, apps.
const essentialsSection = sectionBase.extend({
  type: z.literal("essentials"),
  content: z.object({ items: z.array(fact).max(30) }).strict(),
}).strict();

// A traveller's trip budget (estimated vs actual), not a price quote.
const spendingSection = sectionBase.extend({
  type: z.literal("spending"),
  content: z.object({ currency, items: z.array(z.object({
    id, category: boundedText(120), estimatedMinor: minorUnits, actualMinor: minorUnits.optional(), notes: optionalText(300),
  }).strict()).max(40) }).strict(),
}).strict();

const inclusionSection = sectionBase.extend({
  type: z.literal("inclusions"),
  content: z.object({ included: z.array(boundedText(500)).max(100), excluded: z.array(boundedText(500)).max(100) }).strict(),
}).strict();

const checklistSection = (type) => sectionBase.extend({
  type: z.literal(type),
  content: z.object({ groups: z.array(z.object({ id, title: boundedText(120), items: z.array(z.object({ id, label: boundedText(500), required: z.boolean().default(false) }).strict()).max(100) }).strict()).max(30) }).strict(),
}).strict();

const safetySection = sectionBase.extend({
  type: z.literal("safety"),
  content: z.object({ emergency: z.array(z.object({ id, label: boundedText(120), value: boundedText(300) }).strict()).max(30), guidance: z.array(boundedText(1_000)).max(50), dos: textList(30, 300), donts: textList(30, 300) }).strict(),
}).strict();

const documentsSection = sectionBase.extend({
  type: z.literal("documents"),
  content: z.object({ items: z.array(z.object({ id, documentId: id, label: boundedText(160), classification: z.enum(["standard", "sensitive"]), description: optionalText(500) }).strict()).max(100) }).strict(),
}).strict();

export const travelPlanSectionSchema = z.discriminatedUnion("type", [
  overviewSection, flightsSection, accommodationSection, itinerarySection, budgetSection,
  entrySection("dining", diningFields), entrySection("transportation"), entrySection("recommendations"),
  inclusionSection, checklistSection("requirements"), checklistSection("packing"), safetySection, documentsSection,
  essentialsSection, spendingSection,
]);

const coverSchema = z.object({
  layout: z.enum(["editorial", "classic", "immersive"]),
  headline: boundedText(160), subheading: optionalText(500), heroMediaId: id.nullable().default(null),
}).strict();

const closingSchema = z.object({
  visible: z.boolean().default(true), heading: boundedText(160), message: boundedText(2_000), actionLabel: optionalText(80), action: z.enum(["confirm", "contact", "download", "none"]).default("none"), mediaId: id.nullable().default(null),
}).strict();

function withDestinationHeadline(trip) {
  const stops = trip?.destinations;
  if (!Array.isArray(stops) || !stops.length || !stops.every(stop => stop && typeof stop === "object" && typeof stop.countryCode === "string")) return trip;
  const place = stop => typeof stop.place === "string" ? stop.place.trim() : "";
  const headline = destinationsHeadline(stops.map(stop => ({ countryCode: stop.countryCode, place: place(stop) })));
  return headline ? { ...trip, destination: headline } : trip;
}

export const travelPlanBodySchema = z.object({
  schemaVersion: z.literal(1),
  // With stops listed, the destination headline is always built from them, so it can't disagree.
  trip: z.preprocess(withDestinationHeadline, z.object({ title: boundedText(160), destination: boundedText(160), startDate: isoDate, endDate: isoDate, currency, travellerLabel: optionalText(160), travellerCount: z.number().int().min(1).max(500).optional(),
    destinations: z.array(z.object({ countryCode: z.enum(countryCodes), place: optionalText(120) }).strict()).max(20).optional() }).strict()),
  cover: coverSchema,
  packDetails: z.object({
    welcome: optionalText(4_000), purpose: optionalText(200), practicalInfo: optionalText(4_000), insurance: optionalText(4_000),
    signOff: optionalText(80), signature: optionalText(80), plannerNote: optionalText(1_000),
    facts: z.array(fact).max(12).optional(), onArrival: textList(20, 300),
  }).strict().optional(),
  sections: z.array(travelPlanSectionSchema).max(80),
  closing: closingSchema,
}).strict().superRefine((body, context) => {
  if (body.trip.endDate < body.trip.startDate) context.addIssue({ code: z.ZodIssueCode.custom, path: ["trip", "endDate"], message: "End date must be on or after the start date." });
  const sectionIds = new Set();
  const recommended = [];
  for (const [index, section] of body.sections.entries()) {
    if (sectionIds.has(section.id)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["sections", index, "id"], message: "Section IDs must be unique." });
    sectionIds.add(section.id);
    if (section.type === "spending" && section.content.currency !== body.trip.currency) context.addIssue({ code: z.ZodIssueCode.custom, path: ["sections", index, "content", "currency"], message: "Trip budget currency must match trip currency." });
    if (section.type === "budget") {
      if (section.content.currency !== body.trip.currency) context.addIssue({ code: z.ZodIssueCode.custom, path: ["sections", index, "content", "currency"], message: "Budget currency must match trip currency." });
      for (const [optionIndex, option] of section.content.options.entries()) {
        if (!Number.isSafeInteger(option.totalMinor)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["sections", index, "content", "options", optionIndex, "lines"], message: "Pricing total exceeds the supported range." });
      }
      recommended.push(...section.content.options.filter((option) => option.recommended));
    }
    if (section.type === "itinerary") {
      const days = new Set();
      for (const [dayIndex, day] of section.content.days.entries()) {
        if (days.has(day.day)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["sections", index, "content", "days", dayIndex, "day"], message: "Itinerary day numbers must be unique." });
        days.add(day.day);
        if (day.date < body.trip.startDate || day.date > body.trip.endDate) context.addIssue({ code: z.ZodIssueCode.custom, path: ["sections", index, "content", "days", dayIndex, "date"], message: "Itinerary dates must fall within the trip dates." });
      }
    }
    if (section.type === "accommodation") for (const [itemIndex, item] of section.content.items.entries()) {
      if (item.checkOut <= item.checkIn) context.addIssue({ code: z.ZodIssueCode.custom, path: ["sections", index, "content", "items", itemIndex, "checkOut"], message: "Check-out must be after check-in." });
    }
    if (section.type === "flights") for (const [itemIndex, item] of section.content.items.entries()) {
      // Comparable only when both airports have a zone, or neither does.
      if (Boolean(item.arrival.timeZone) === Boolean(item.departure.timeZone) && Date.parse(item.arrival.dateTime) <= Date.parse(item.departure.dateTime)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["sections", index, "content", "items", itemIndex, "arrival"], message: "Arrival must be after departure." });
    }
  }
  if (recommended.length > 1) context.addIssue({ code: z.ZodIssueCode.custom, path: ["sections"], message: "Only one pricing option may be recommended." });
});

export function travelPlanReferences(body) {
  const mediaIds = new Set([body.cover.heroMediaId, body.closing.mediaId].filter(Boolean));
  const documentIds = new Set();
  for (const section of body.sections) {
    if (["accommodation", "itinerary", "dining", "transportation", "recommendations"].includes(section.type)) {
      const records = section.type === "itinerary" ? section.content.days : section.content.items;
      for (const record of records) for (const media of record.media || []) mediaIds.add(media.mediaId);
    }
    if (section.type === "documents") for (const item of section.content.items) documentIds.add(item.documentId);
  }
  return { mediaIds: [...mediaIds], documentIds: [...documentIds] };
}

export const travelPlanIdSchema = z.string().uuid();
export const travelPlanReferenceSchema = z.string().regex(/^TP-[A-F0-9]{12}$/);
export const travelPlanStageSchema = z.enum(["proposal", "pack"]);
export const travelPlanStatusSchema = z.enum(["draft", "ready_for_review", "approved", "sent", "viewed", "accepted", "declined", "expired", "delivered", "archived"]);
export const createTravelPlanSchema = z.object({
  stage: travelPlanStageSchema.default("proposal"),
  sourceKind: z.enum(["scratch", "enquiry", "template"]),
  sourceId: id.nullable().default(null),
  body: travelPlanBodySchema,
}).strict().superRefine((value, context) => {
  if ((value.sourceKind === "scratch") !== (value.sourceId === null)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["sourceId"], message: "Choose a source for enquiry or template creation." });
});
export const saveTravelPlanSchema = z.object({ body: travelPlanBodySchema, expectedVersion: z.number().int().min(1).max(2_147_483_646) }).strict();
export const transitionTravelPlanSchema = z.object({ expectedVersion: z.number().int().min(1).max(2_147_483_646) }).strict();

export class TravelPlanError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
