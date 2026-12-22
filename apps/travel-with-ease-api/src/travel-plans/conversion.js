import { travelPlanBodySchema } from "./schema.js";

// Accepted proposal → Travel Pack. Pure functions, shared by the API and the
// CMS so the summary staff read is exactly what conversion does.

const plural = (count, one, many = one + "s") => `${count} ${count === 1 ? one : many}`;

// Pricing options chosen by participants who accepted the approved version.
export function chosenOptionIds(decisions = []) {
  return [...new Set(decisions.filter(item => item.decision === "accepted" && item.selected_option_id).map(item => item.selected_option_id))];
}

// The pack keeps only the options participants chose. With no recorded
// choice every option stays, and the summary asks staff to confirm one.
export function packBodyFromProposal(body, chosen = []) {
  const picked = new Set(chosen);
  if (!picked.size) return body;
  return {
    ...body,
    sections: body.sections.map(section => {
      if (section.type !== "budget") return section;
      const options = section.content.options.filter(option => picked.has(option.id));
      if (!options.length || options.length === section.content.options.length) return section;
      return { ...section, content: { ...section.content, options: options.map((option, index) => ({ ...option, recommended: index === 0 })) } };
    }),
  };
}

// Booking details a Travel Pack still needs before it is sent.
export function packOutstanding(body) {
  const visible = body.sections.filter(section => section.visible);
  const items = type => visible.filter(section => section.type === type).flatMap(section => section.content.items);
  const outstanding = [];
  const flights = items("flights"), stays = items("accommodation");
  const unbookedFlights = flights.filter(item => !item.bookingReference).length;
  const unbookedStays = stays.filter(item => !item.bookingReference).length;
  if (unbookedFlights) outstanding.push({ key: "flights", label: `${plural(unbookedFlights, "flight")} without a booking reference` });
  if (unbookedStays) outstanding.push({ key: "accommodation", label: `${plural(unbookedStays, "stay")} without a booking reference` });
  const options = visible.filter(section => section.type === "budget").flatMap(section => section.content.options);
  if (options.length > 1) outstanding.push({ key: "pricing", label: `${plural(options.length, "pricing option")} still listed; keep the one booked` });
  return outstanding;
}

export function conversionSummary(body, decisions = []) {
  const chosen = chosenOptionIds(decisions);
  const pack = packBodyFromProposal(travelPlanBodySchema.parse(body), chosen);
  const allOptions = body.sections.filter(section => section.type === "budget").flatMap(section => section.content.options);
  const kept = new Set(pack.sections.filter(section => section.type === "budget").flatMap(section => section.content.options.map(option => option.id)));
  const accepted = decisions.filter(item => item.decision === "accepted");
  return {
    carried: {
      travellers: accepted.map(item => item.name).filter(Boolean),
      sections: pack.sections.filter(section => section.visible).map(section => section.title),
      options: allOptions.filter(option => kept.has(option.id)).map(option => option.name),
    },
    excluded: {
      options: allOptions.filter(option => !kept.has(option.id)).map(option => option.name),
      hiddenSections: pack.sections.filter(section => !section.visible).map(section => section.title),
    },
    outstanding: packOutstanding(pack),
  };
}
