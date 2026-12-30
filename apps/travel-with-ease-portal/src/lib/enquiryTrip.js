import { destinationName, tripName } from "../../../travel-with-ease-api/src/notifications/trip-details.js";
import { describeTravelDates, parseTravelDates } from "../../../travel-with-ease-api/src/enquiries/questionnaires/index.js";
import { formatTravelPlanDateRange } from "./travelPlanDraft.js";

const text = value => typeof value === "string" ? value.trim() : "";
const first = values => values.find(value => value !== undefined && value !== null && value !== "");

/**
 * What a client told us, ready to start a proposal. The detailed questionnaire
 * outranks the first enquiry. Anything unclear is left for staff to complete.
 */
export function enquiryTrip(enquiry) {
  const details = enquiry?.details || {}, answers = details.answers || {};
  const destination = destinationName(first([answers["541981576"], answers["300000010"], details.destination]));
  const dates = text(first([answers["2025794352"], answers["300000011"], details.travelTimeframe]));
  // Flexible answers can carry a range too; one date alone is left for staff.
  const parsed = parseTravelDates(dates);
  const range = parsed?.start && parsed?.end ? [parsed.start, parsed.end] : null;
  const count = Number(first([answers["836507955"], answers["300000015"], details.travellers]));
  const travellerCount = Number.isInteger(count) && count >= 1 && count <= 500 ? count : undefined;
  const name = text(enquiry?.contact?.name).slice(0, 160);
  const packageTitle = text(enquiry?.package);
  const trip = destination ? tripName(destination) : name ? `trip for ${name}` : "";
  const title = (packageTitle || trip.replace(/^./, letter => letter.toUpperCase())).slice(0, 160);
  return {
    trip: {
      ...(title ? { title } : {}), ...(destination ? { destination } : {}),
      ...(range ? { startDate: range[0], endDate: range[1] } : {}),
      ...(travellerCount ? { travellerCount } : {}), travellerLabel: name,
    },
    summary: [
      enquiry?.package || enquiry?.service,
      parsed ? describeTravelDates(dates, formatTravelPlanDateRange, date => formatTravelPlanDateRange(date, date)) : dates,
      travellerCount && `${travellerCount} traveller${travellerCount === 1 ? "" : "s"}`,
    ].filter(Boolean).join(" · "),
  };
}

// Proposals are for group trips only; the API enforces the same rule.
// Every other enquiry becomes a travel plan, delivered as a Travel Pack.
export const isGroupTrip = enquiry => enquiry?.serviceId === "group";
export const proposalGroupOnlyMessage = "Proposals are only for group trips. Create a travel plan from Travel Packs instead.";
