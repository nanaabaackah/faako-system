import fullTripSource from "./source/full-trip-planning.json" with { type: "json" };
import groupTripSource from "./source/group-trip-planning.json" with { type: "json" };
import startHereSource from "./source/start-here.json" with { type: "json" };

export const QUESTIONNAIRE_VERSION = "2026-11-21.1";
export const QUESTIONNAIRE_ID = "twe-smart-enquiry";

export const SERVICE_OPTIONS = Object.freeze([
  { id: "readiness", slug: "travel-readiness-session", title: "Travel Readiness Session" },
  { id: "full_planning", slug: "full-trip-planning", title: "Full Trip Planning" },
  { id: "premium", slug: "premium-concierge", title: "Premium Concierge" },
  { id: "group", slug: "group-trip-planning", title: "Group Trip Planning" },
]);

const deferred = Object.freeze({
  "1811901185": "health_data_policy_pending",
  "180737542": "privacy_data_minimisation",
  "1263904381": "commercial_policy_pending",
  "1719024406": "commercial_policy_pending",
  "1366732008": "commercial_policy_conflict",
  "858286919": "commercial_policy_conflict",
});

const metadata = Object.freeze({
  "2025794352": { type: "DATE_RANGE" },
  "300000011": { type: "DATE_RANGE", description: "Choose your proposed travel dates, or indicate that you are flexible." },
  "476632894": { inputMode: "text", autoComplete: "name", contactField: "name" },
  "1078451195": { inputMode: "tel", autoComplete: "tel", contactField: "phone" },
  "214964047": { inputMode: "email", autoComplete: "email", contactField: "email" },
  "1444304495": { maxSelections: 3 },
  "300000015": { inputMode: "number", min: 4, max: 100, integer: true },
  "300000019": { maxSelections: 3 },
  "300000023": { format: "currency_amount", currencies: Object.freeze(["GHS", "USD", "GBP"]) },
  "1366732008": { requireAllOptions: true },
  "180737542": { sensitive: "visa_summary", access: "authorised_enquiry_staff" },
});

function normaliseSource(source, sourceKey) {
  let section = { id: "introduction", title: "Introduction", order: 0 };
  return source.items.map((item) => {
    if (item.type === "PAGE_BREAK") section = { id: item.id, title: item.title, description: item.description || "", order: item.order };
    return Object.freeze({
      source: sourceKey,
      sourceFormId: source.formId,
      id: item.id,
      order: item.order,
      sectionId: item.sectionId || section.id,
      sectionTitle: item.type === "PAGE_BREAK" ? item.title : section.title,
      type: item.type,
      label: item.title,
      description: item.description || "",
      required: Boolean(item.required),
      options: Object.freeze((item.options || []).map((option) => option.label)),
      allowOther: Boolean(item.allowOther),
      collection: deferred[item.id] ? "deferred" : "approved",
      deferredReason: deferred[item.id] || null,
      ...(metadata[item.id] || {}),
    });
  });
}

export const sourceQuestionnaires = Object.freeze({
  startHere: Object.freeze({
    id: "twe-start-here", version: QUESTIONNAIRE_VERSION, title: startHereSource.title,
    sourceFormId: startHereSource.formId,
    items: Object.freeze(normaliseSource(startHereSource, "start_here")),
  }),
  fullTripPlanning: Object.freeze({
    id: "twe-full-trip-planning", version: QUESTIONNAIRE_VERSION, title: fullTripSource.title,
    sourceFormId: fullTripSource.formId,
    items: Object.freeze(normaliseSource(fullTripSource, "full_trip_planning")),
  }),
  groupTripPlanning: Object.freeze({
    id: "twe-group-trip-planning", version: QUESTIONNAIRE_VERSION, title: groupTripSource.title,
    sourceFormId: groupTripSource.formId,
    items: Object.freeze(normaliseSource(groupTripSource, "group_trip_planning")),
  }),
});

export const questions = Object.freeze(Object.fromEntries(
  [...sourceQuestionnaires.startHere.items, ...sourceQuestionnaires.fullTripPlanning.items,
    ...sourceQuestionnaires.groupTripPlanning.items.filter((item) => !["476632894", "1078451195", "214964047"].includes(item.id))]
    .filter((item) => !["PAGE_BREAK", "SECTION_HEADER"].includes(item.type))
    .map((item) => [item.id, item]),
));

const step = (id, title, questionIds, routes = ["all"]) => Object.freeze({
  id, title, questionIds: Object.freeze(questionIds), routes: Object.freeze(routes),
});

export const questionnaireSteps = Object.freeze([
  step("support", "Choose your support", ["1428564940", "1997323435", "1653151808"], ["router", "planning", "safe_general"]),
  step("trip", "Your trip", ["541981576", "2025794352", "1087568926", "836507955", "502234433", "180737542"], ["planning", "safe_general", "package"]),
  step("experience", "Travel experience", ["539186385", "1817301688", "981551413"], ["planning"]),
  step("preferences", "Preferences", ["1056249278", "822834325", "1444304495", "1376109963", "1811901185", "130319592", "1518570516", "353526436", "410814081", "1379519325"], ["planning"]),
  step("extras", "Additional details", ["1263904381", "1719024406", "913802249", "1288466099"], ["planning", "safe_general", "package"]),
  step("contact", "Your details", ["476632894", "1078451195", "214964047"], ["router", "planning", "safe_general", "package"]),
  step("group-lead", "About you", ["476632894", "214964047", "1078451195", "300000004", "300000005"], ["group"]),
  step("group-trip", "About the trip", ["300000006", "300000007", "300000008"], ["group"]),
  step("group-dates", "Where and when", ["300000009", "300000010", "300000011", "300000012", "300000013", "300000014"], ["group"]),
  step("group-size", "The group", ["300000015", "300000016", "300000017", "300000018"], ["group"]),
  step("group-vibe", "The vibe", ["300000019", "300000020", "300000021", "300000022"], ["group"]),
  step("group-budget", "Budget and costs", ["300000023", "300000024", "300000025", "300000026", "300000027", "300000028"], ["group"]),
  step("group-next", "Timing and next steps", ["300000029", "300000030"], ["group"]),
]);

export const branching = Object.freeze({
  serviceRouterQuestionId: "1428564940",
  notSureQuestionId: "1653151808",
  visaQuestionId: "502234433",
  visaDetailsQuestionId: "180737542",
  groupDestinationStatusQuestionId: "300000009",
  groupDestinationDetailsQuestionId: "300000010",
  groupCostCoverageQuestionId: "300000026",
  groupCostCoverageDetailsQuestionId: "300000027",
  serviceAnswers: Object.freeze({
    "I need general travel advice to get ready (documents, budget, airport flow)": "readiness",
    "I want full trip planning (itinerary, accommodation, activities, bookings)": "full_planning",
    "I’m not sure yet — please guide me": "not_sure",
  }),
  notSureAnswers: Object.freeze({
    "I mainly need expert advice to feel ready and confident": "readiness",
    "I want everything planned for me so I just show up and enjoy": "full_planning",
  }),
});

export function selectedServiceFromAnswers(answers = {}, preset = "") {
  if (SERVICE_OPTIONS.some((service) => service.id === preset)) return preset;
  const initial = branching.serviceAnswers[answers[branching.serviceRouterQuestionId]] || "";
  if (initial !== "not_sure") return initial;
  return branching.notSureAnswers[answers[branching.notSureQuestionId]] || "not_sure";
}

export function questionnaireRoute(context = {}, answers = {}) {
  if (context.packageId) return "package";
  const service = selectedServiceFromAnswers(answers, context.serviceId);
  if (!service || service === "not_sure") return "router";
  if (service === "group") return "group";
  return ["full_planning", "premium"].includes(service) ? "planning" : "safe_general";
}

export function applicableQuestionIds(context = {}, answers = {}) {
  const route = questionnaireRoute(context, answers);
  const ids = questionnaireSteps
    .filter((item) => item.routes.includes("all") || item.routes.includes(route))
    .flatMap((item) => item.questionIds)
    .filter((id) => questions[id]?.collection === "approved");
  if (context.serviceId || context.packageId) {
    for (const id of [branching.serviceRouterQuestionId, "1997323435", branching.notSureQuestionId]) {
      const index = ids.indexOf(id);
      if (index >= 0) ids.splice(index, 1);
    }
  }
  if (answers[branching.serviceRouterQuestionId] !== "I’m not sure yet — please guide me") {
    const index = ids.indexOf(branching.notSureQuestionId);
    if (index >= 0) ids.splice(index, 1);
  }
  if (answers[branching.visaQuestionId] !== "Yes") {
    const index = ids.indexOf(branching.visaDetailsQuestionId);
    if (index >= 0) ids.splice(index, 1);
  }
  if (!["Yes, we have decided", "We have a shortlist"].includes(answers[branching.groupDestinationStatusQuestionId])) {
    const index = ids.indexOf(branching.groupDestinationDetailsQuestionId);
    if (index >= 0) ids.splice(index, 1);
  }
  if (!["The group will cover the celebrant or organiser's costs", "A sponsor, employer or organisation will pay part"].includes(answers[branching.groupCostCoverageQuestionId])) {
    const index = ids.indexOf(branching.groupCostCoverageDetailsQuestionId);
    if (index >= 0) ids.splice(index, 1);
  }
  return Object.freeze([...new Set(ids)]);
}

// Preserve the stored string answer contract and pinned TEXT definitions. New
// definitions can explicitly use DATE_RANGE; historic text answers remain readable.
export const FLEXIBLE_TRAVEL_DATES = "Flexible dates";
export function isTravelDateRangeQuestion(question) {
  return question.type === "DATE_RANGE" || (question.type === "TEXT" && ["2025794352", "300000011"].includes(question.id));
}

// How far either way flexible dates may move. Labels are part of the stored
// answer, so they must never be reworded; add new options instead.
export const TRAVEL_DATE_FLEXIBILITY = Object.freeze([
  Object.freeze({ days: 1, label: "±1 day" }),
  Object.freeze({ days: 2, label: "±2 days" }),
  Object.freeze({ days: 3, label: "±3 days" }),
  Object.freeze({ days: 5, label: "±5 days" }),
  Object.freeze({ days: 7, label: "±1 week" }),
  Object.freeze({ days: 14, label: "±2 weeks" }),
]);

const isoDate = text => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(text + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text;
};

/**
 * Travel dates stay a plain string answer, so every older reader still shows
 * something sensible. Accepted shapes:
 *   "2027-02-12 to 2027-02-19"                          fixed dates
 *   "Flexible dates"                                    flexible, nothing more
 *   "Flexible dates: 2027-02-12 to 2027-02-19, ±3 days" flexible with dates
 *   "Flexible dates: from 2027-02-12" / "until 2027-02-19" / "±1 week"
 * Returns { flexible, start, end, flexibilityDays } or null when invalid.
 */
export function parseTravelDates(value) {
  if (typeof value !== "string") return null;
  if (value === FLEXIBLE_TRAVEL_DATES) return { flexible: true, start: null, end: null, flexibilityDays: null };
  const fixed = /^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/.exec(value);
  if (fixed) return isoDate(fixed[1]) && isoDate(fixed[2]) && fixed[1] <= fixed[2] ? { flexible: false, start: fixed[1], end: fixed[2], flexibilityDays: null } : null;
  const prefix = `${FLEXIBLE_TRAVEL_DATES}: `;
  if (!value.startsWith(prefix)) return null;
  const parts = value.slice(prefix.length).split(", ");
  if (!parts.length || parts.length > 2) return null;
  const option = TRAVEL_DATE_FLEXIBILITY.find(item => item.label === parts.at(-1));
  if (option) parts.pop();
  if (parts.length > 1) return null;
  let start = null, end = null;
  if (parts.length) {
    const dates = /^(?:(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})|from (\d{4}-\d{2}-\d{2})|until (\d{4}-\d{2}-\d{2}))$/.exec(parts[0]);
    if (!dates) return null;
    start = dates[1] || dates[3] || null;
    end = dates[2] || dates[4] || null;
    if ((start && !isoDate(start)) || (end && !isoDate(end)) || (start && end && end < start)) return null;
  }
  return { flexible: true, start, end, flexibilityDays: option?.days ?? null };
}

// The canonical stored answer for a date choice; "" means nothing chosen.
export function formatTravelDates({ flexible = false, start = null, end = null, flexibilityDays = null } = {}) {
  if (!flexible) return start || end ? `${start || ""} to ${end || ""}` : "";
  const dates = start && end ? `${start} to ${end}` : start ? `from ${start}` : end ? `until ${end}` : "";
  const label = TRAVEL_DATE_FLEXIBILITY.find(item => item.days === flexibilityDays)?.label || "";
  const parts = [dates, label].filter(Boolean);
  return parts.length ? `${FLEXIBLE_TRAVEL_DATES}: ${parts.join(", ")}` : FLEXIBLE_TRAVEL_DATES;
}

export function isValidTravelDateRange(value) {
  return parseTravelDates(value) !== null;
}

// Readable wording for staff and clients, with the caller's date formatter.
export function describeTravelDates(value, formatRange, formatDate = formatRange) {
  const parsed = parseTravelDates(value);
  if (!parsed) return null;
  const dates = parsed.start && parsed.end ? formatRange(parsed.start, parsed.end)
    : parsed.start ? `from ${formatDate(parsed.start)}` : parsed.end ? `until ${formatDate(parsed.end)}` : "";
  if (!parsed.flexible) return dates;
  const label = TRAVEL_DATE_FLEXIBILITY.find(item => item.days === parsed.flexibilityDays)?.label;
  const note = label ? `flexible, ${label}` : "flexible";
  return dates ? `${dates} (${note})` : `Flexible dates${label ? ` (${label})` : ""}`;
}

export function publicQuestionnaireDefinition() {
  return Object.freeze({ id: QUESTIONNAIRE_ID, version: QUESTIONNAIRE_VERSION, steps: questionnaireSteps, questions, branching });
}
