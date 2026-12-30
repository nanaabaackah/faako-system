import { SERVICE_OPTIONS, branching } from "../../../travel-with-ease-api/src/enquiries/questionnaires/index.js";
import { plainRichText } from "../../../travel-with-ease-api/src/content/rich-text.js";
import { publishedServices } from "./services.js";

export const HELP_CHOICE = "not_sure";
export const NOT_SURE_ANSWER = Object.entries(branching.serviceAnswers).find(([, id]) => id === HELP_CHOICE)[0];

const approved = (id) => SERVICE_OPTIONS.find((service) => service.id === id);

/** Names, fees and descriptions come only from the Services page content. */
export function serviceChoices(page) {
  return publishedServices(page).flatMap(({ slug, title, fee, text }) => {
    const service = SERVICE_OPTIONS.find((item) => item.slug === slug);
    return service ? [{ id: service.id, title, fee, text: plainRichText(text) }] : [];
  });
}

/** Packages carry their own price. A saved service stays available if it is no longer listed. */
export function choicesForEntry(entry, choices = []) {
  if (!choices.length || entry.entryType === "package" || entry.context.packageId) return [];
  const saved = approved(entry.context.serviceId);
  return saved && !choices.some((item) => item.id === saved.id)
    ? [...choices, { id: saved.id, title: saved.title, fee: "", text: "" }] : choices;
}

/** Apply the visitor's choice using the approved title the API verifies. */
export function entryWithService(entry, choice) {
  const service = approved(choice);
  if (service) return { ...entry, context: { serviceId: service.id, serviceTitle: service.title } };
  return { entryType: entry.entryType === "service" ? "general" : entry.entryType, context: {} };
}

/** "Help me choose" already answers the first routing question. */
export function answersWithService(answers, choice) {
  const next = { ...answers };
  if (choice === HELP_CHOICE) next[branching.serviceRouterQuestionId] = NOT_SURE_ANSWER;
  else delete next[branching.serviceRouterQuestionId];
  return next;
}
