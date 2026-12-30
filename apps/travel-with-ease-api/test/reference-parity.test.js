import test from "node:test";
import assert from "node:assert/strict";
import { mergeProposalIntoPack, proposalAmendmentImpact } from "../src/travel-plans/amendments.js";
import { buildPackProjection } from "../src/travel-plans/pack-client.js";
import { projectProposal } from "../src/travel-plans/proposal-client.js";
import { travelPlanBodySchema } from "../src/travel-plans/schema.js";

const uid = n => "20000000-0000-4000-8000-" + String(n).padStart(12, "0");
const base = { schemaVersion: 1, trip: { title: "Trip", destination: "Accra", startDate: "2027-01-01", endDate: "2027-01-10", currency: "GHS", travellerCount: 2 }, cover: { layout: "classic", headline: "Trip" }, closing: { heading: "Enjoy", message: "Safe travels" } };
const flight = (extra = {}) => ({ id: uid(2), carrier: "Air", flightNumber: "AW 101", departure: { location: "London Heathrow", code: "LHR", terminal: "T2", dateTime: "2027-01-01T09:00:00Z" }, arrival: { location: "Accra", code: "ACC", terminal: "T3", dateTime: "2027-01-01T15:00:00Z" },
  direction: "outbound", stops: "Non-stop", seat: "Window, row 12", cabinBaggage: "1 × 7 kg", holdBaggage: "2 × 23 kg", checkIn: "Opens 3 hours before", policies: ["Bring a printed itinerary"], bookingReference: "PNR-SECRET", notes: "INTERNAL", ...extra });
const stay = (extra = {}) => ({ id: uid(4), name: "Hotel", location: "Osu, Accra", checkIn: "2027-01-01", checkOut: "2027-01-05", checkInTime: "14:00", checkOutTime: "11:00", inclusions: ["Breakfast"], phone: "+233 30 000 0000", email: "stay@example.com",
  directionsUrl: "https://maps.example.com/hotel", arrivalTransfer: "Driver waits in arrivals with your name", bookingReference: "CONF-SECRET", media: [], ...extra });
const sections = (flightExtra, stayExtra) => [
  { id: uid(1), type: "flights", title: "Flights", layout: "tickets", visible: true, summary: "Outbound and return", content: { items: [flight(flightExtra)] } },
  { id: uid(3), type: "accommodation", title: "Stay", layout: "classic", visible: true, content: { items: [stay(stayExtra)] } },
  { id: uid(5), type: "itinerary", title: "Days", layout: "timeline", visible: true, content: { days: [{ id: uid(6), day: 1, date: "2027-01-01", title: "Arrival", city: "Accra", experiences: [], media: [] }] } },
  { id: uid(7), type: "dining", title: "Eat", layout: "split", visible: true, content: { items: [{ id: uid(8), heading: "Chop bar", cuisine: "Ghanaian", priceLevel: 2, media: [] }] } },
  { id: uid(9), type: "safety", title: "Stay safe", layout: "classic", visible: true, content: { emergency: [], guidance: [], dos: ["Carry small notes"], donts: ["Photograph officials"] } },
  { id: uid(10), type: "essentials", title: "Know before you go", layout: "classic", visible: true, content: { items: [{ id: uid(11), label: "Power", value: "Type G, 230 V" }] } },
  { id: uid(12), type: "spending", title: "Your trip budget", layout: "classic", visible: true, content: { currency: "GHS", items: [{ id: uid(13), category: "Meals", estimatedMinor: 50000, actualMinor: 42000, notes: "Mostly local" }] } },
];
const packDetails = { welcome: "Hello", signOff: "With love,", signature: "Abena", plannerNote: "Call me any time", facts: [{ id: uid(14), label: "Time zone", value: "GMT" }], onArrival: ["Buy a local SIM"] };

test("existing revisions without the new fields still validate", () => {
  const legacy = { ...base, trip: { ...base.trip, travellerCount: undefined }, sections: [{ id: uid(1), type: "flights", title: "Flights", layout: "tickets", visible: true, content: { items: [{ id: uid(2), carrier: "Air", departure: { location: "LHR", dateTime: "2027-01-01T09:00:00Z" }, arrival: { location: "ACC", dateTime: "2027-01-01T15:00:00Z" }, bookingReference: "X" }] } }] };
  assert.equal(travelPlanBodySchema.safeParse(legacy).success, true);
});

test("new fields are validated at the boundary", () => {
  const bad = [
    sections({ departure: { ...flight().departure, code: "lhr" } }),
    sections({}, { checkInTime: "2pm" }),
    sections({}, { directionsUrl: "http://maps.example.com" }),
    sections({}, { email: "not-an-email" }),
  ];
  for (const candidate of bad) assert.equal(travelPlanBodySchema.safeParse({ ...base, sections: candidate }).success, false);
  const wrongCurrency = sections();
  wrongCurrency[6] = { ...wrongCurrency[6], content: { ...wrongCurrency[6].content, currency: "USD" } };
  assert.equal(travelPlanBodySchema.safeParse({ ...base, sections: wrongCurrency }).success, false);
});

test("pack shows reference details; booking references only when staff choose to", () => {
  const hiddenRefs = buildPackProjection({ ...base, packDetails, sections: sections() }).pack;
  const json = JSON.stringify(hiddenRefs);
  for (const secret of ["PNR-SECRET", "CONF-SECRET", "INTERNAL", uid(14)]) assert.equal(json.includes(secret), false);
  const [flights, stays, days, dining, safety, essentials, spending] = hiddenRefs.sections;
  assert.equal(flights.summary, "Outbound and return");
  assert.deepEqual(flights.content.items[0].departure, { location: "London Heathrow", code: "LHR", terminal: "T2", dateTime: "2027-01-01T09:00:00Z" });
  assert.equal(flights.content.items[0].holdBaggage, "2 × 23 kg");
  assert.deepEqual(flights.content.items[0].policies, ["Bring a printed itinerary"]);
  assert.equal(stays.content.items[0].checkInTime, "14:00");
  assert.equal(stays.content.items[0].arrivalTransfer, "Driver waits in arrivals with your name");
  assert.equal(days.content.days[0].city, "Accra");
  assert.deepEqual(dining.content.items[0], { heading: "Chop bar", cuisine: "Ghanaian", priceLevel: 2 });
  assert.deepEqual(safety.content.dos, ["Carry small notes"]);
  assert.deepEqual(essentials.content.items, [{ label: "Power", value: "Type G, 230 V" }]);
  assert.deepEqual(spending.content.items[0], { category: "Meals", estimatedMinor: 50000, actualMinor: 42000, notes: "Mostly local" });
  assert.equal(hiddenRefs.trip.travellerCount, 2);
  assert.deepEqual(hiddenRefs.packDetails.facts, [{ label: "Time zone", value: "GMT" }]);
  assert.equal(hiddenRefs.packDetails.signature, "Abena");

  const shown = buildPackProjection({ ...base, sections: sections({ showBookingReference: true }, { showBookingReference: true }) }).pack;
  assert.equal(shown.sections[0].content.items[0].bookingReference, "PNR-SECRET");
  assert.equal(shown.sections[1].content.items[0].bookingReference, "CONF-SECRET");
});

test("proposals never show pack-only details, booking references or the trip budget", () => {
  const proposal = projectProposal({ ...base, packDetails, sections: sections({ showBookingReference: true }, { showBookingReference: true }) });
  const json = JSON.stringify(proposal);
  for (const secret of ["PNR-SECRET", "CONF-SECRET", "Window, row 12", "23 kg", "+233", "Driver waits", "Your trip budget", "Abena", "Outbound and return"]) assert.equal(json.includes(secret), false, secret);
  assert.equal(proposal.sections.some(section => section.type === "spending"), false);
  assert.equal(proposal.trip.travellerCount, undefined);
});

test("a proposal update keeps the details staff added to the pack", () => {
  const pack = { ...base, packDetails, sections: sections({ showBookingReference: true, clientNotes: "Arrive early" }, { showBookingReference: true }) };
  const proposalSections = sections().filter(section => section.type !== "spending").map(section => {
    if (section.type === "flights") return { ...section, summary: undefined, content: { items: [{ ...flight(), seat: undefined, cabinBaggage: undefined, holdBaggage: undefined, checkIn: undefined, policies: undefined, flightNumber: "AW 202" }] } };
    if (section.type === "accommodation") return { ...section, content: { items: [{ ...stay(), checkInTime: undefined, phone: undefined, arrivalTransfer: undefined }] } };
    return section;
  });
  const merged = mergeProposalIntoPack({ ...base, sections: proposalSections }, pack);
  const [flights, stays] = merged.sections;
  assert.equal(flights.summary, "Outbound and return");
  assert.equal(flights.content.items[0].flightNumber, "AW 202");
  assert.equal(flights.content.items[0].seat, "Window, row 12");
  assert.equal(flights.content.items[0].clientNotes, "Arrive early");
  assert.equal(flights.content.items[0].showBookingReference, true);
  assert.equal(stays.content.items[0].checkInTime, "14:00");
  assert.equal(stays.content.items[0].arrivalTransfer, "Driver waits in arrivals with your name");
  assert.ok(merged.sections.some(section => section.type === "spending"), "pack-only trip budget is kept");
  assert.equal(travelPlanBodySchema.safeParse(merged).success, true);
});

test("showing a booking reference is not a material proposal change", () => {
  const before = { ...base, sections: sections() };
  const after = { ...base, sections: sections({ showBookingReference: true }) };
  after.sections[0] = { ...after.sections[0], summary: "Changed contents line" };
  assert.equal(proposalAmendmentImpact(before, after).material, false);
});

test("airport time zones are optional, checked against the entered time and kept through updates", () => {
  const place = (timeZone, dateTime, location = "Accra", code = "ACC") => ({ location, code, dateTime, ...(timeZone ? { timeZone } : {}) });
  const parse = (departure, arrival) => travelPlanBodySchema.safeParse({ ...base, sections: sections({ departure, arrival }) });
  const accra = place("Africa/Accra", "2027-01-01T09:00:00Z");
  const istanbul = place("Europe/Istanbul", "2027-01-01T19:00:00+03:00", "Istanbul", "IST");
  assert.equal(parse(accra, istanbul).success, true);
  assert.equal(parse(place("Mars/Base", accra.dateTime), istanbul).success, false);
  assert.equal(parse(accra, { ...istanbul, dateTime: "2027-01-01T19:00:00Z" }).success, false, "offset must match the zone");
  assert.equal(parse(place("Europe/London", "2027-03-28T01:30:00Z"), place("Europe/London", "2027-03-28T05:00:00+01:00")).success, false, "skipped clock time");
  // Westward across the date line: earlier by the clock, later in fact.
  assert.equal(parse(place("Pacific/Auckland", "2027-01-02T09:00:00+13:00"), place("Pacific/Honolulu", "2027-01-01T19:00:00-10:00")).success, true);
  // One confirmed zone is not enough to compare the two clocks.
  assert.equal(parse(accra, place(null, "2027-01-01T08:00:00Z")).success, true);
  assert.equal(parse(place(null, "2027-01-01T09:00:00Z"), place(null, "2027-01-01T08:00:00Z")).success, false);

  const zoned = travelPlanBodySchema.parse({ ...base, sections: sections({ departure: place("Africa/Accra", "2027-01-01T09:00:00Z", "London Heathrow", "LHR"), arrival: place("Asia/Tokyo", "2027-01-01T23:00:00+09:00") }) });
  const plain = travelPlanBodySchema.parse({ ...base, sections: sections({ arrival: place(null, "2027-01-01T23:00:00Z") }) });
  assert.equal(projectProposal(zoned).sections[0].content.items[0].arrival.timeZone, "Asia/Tokyo");
  const strip = body => ({ ...body, sections: body.sections.map(s => s.type === "flights" ? { ...s, content: { items: s.content.items.map(i => ({ ...i, departure: { ...i.departure, terminal: undefined } })) } } : s) });
  assert.equal(proposalAmendmentImpact(strip(plain), strip(zoned)).material, false, "confirming a zone is not a commercial change");
  const merged = mergeProposalIntoPack(plain, zoned).sections[0].content.items[0];
  assert.equal(merged.arrival.timeZone, "Asia/Tokyo");
  assert.equal(merged.arrival.dateTime, "2027-01-01T23:00:00+09:00");
  const moved = travelPlanBodySchema.parse({ ...base, sections: sections({ arrival: place(null, "2027-01-01T23:00:00Z", "Kumasi", "KMS") }) });
  assert.equal(mergeProposalIntoPack(moved, zoned).sections[0].content.items[0].arrival.timeZone, undefined, "a different airport needs its own zone");
});

test("destinations are ordered, validated, shown to clients and kept in the pack", () => {
  const destinations = [{ place: "Cape Town", countryCode: "ZA" }, { countryCode: "KE" }];
  const body = travelPlanBodySchema.parse({ ...base, trip: { ...base.trip, destinations }, sections: sections() });
  assert.deepEqual(projectProposal(body).trip.destinations, ["Cape Town, South Africa", "Kenya"]);
  const legacy = travelPlanBodySchema.parse({ ...base, sections: sections() });
  assert.equal("destinations" in projectProposal(legacy).trip, false);
  assert.equal(proposalAmendmentImpact(legacy, body).material, false);
  assert.deepEqual(mergeProposalIntoPack(legacy, body).trip.destinations, destinations);
  const changed = { ...body, trip: { ...body.trip, destinations: [{ countryCode: "FR" }] } };
  assert.deepEqual(mergeProposalIntoPack(changed, body).trip.destinations, [{ countryCode: "FR" }]);
  for (const bad of [[{ countryCode: "ZZ" }], [{ place: "Paris" }], Array(21).fill({ countryCode: "FR" })])
    assert.equal(travelPlanBodySchema.safeParse({ ...base, trip: { ...base.trip, destinations: bad }, sections: sections() }).success, false);
});

const seatBody = flightExtra => ({ ...base, trip: { ...base.trip, travellerCount: 3 }, sections: sections(flightExtra) });
const packFlight = body => buildPackProjection(body).pack.sections.find(section => section.type === "flights").content.items[0];

test("group flights take one seat per traveller within the same bounds", () => {
  assert.equal(travelPlanBodySchema.safeParse(seatBody({ seat: undefined, seats: ["12A", "12B", ""] })).success, true);
  assert.equal(travelPlanBodySchema.safeParse(seatBody({ seats: ["a".repeat(81)] })).success, false);
  assert.equal(travelPlanBodySchema.safeParse(seatBody({ seats: Array.from({ length: 101 }, (_, i) => String(i)) })).success, false);
  assert.equal(travelPlanBodySchema.safeParse(seatBody({ seats: Array.from({ length: 100 }, (_, i) => String(i)) })).success, true);
  // An older revision with only the single seat still validates unchanged.
  const legacy = travelPlanBodySchema.parse(seatBody({}));
  assert.equal(legacy.sections[0].content.items[0].seat, "Window, row 12");
  assert.equal(legacy.sections[0].content.items[0].seats, undefined);
});

test("the client pack lists every filled seat and older packs keep their single seat", () => {
  const group = packFlight(seatBody({ seat: "Old", seats: ["12A", "", " ", "12C"] }));
  assert.deepEqual(group.seats, ["12A", "12C"]);
  assert.equal(group.seat, undefined, "seats replace the older single seat");
  assert.equal(packFlight(seatBody({})).seat, "Window, row 12");
  assert.equal(packFlight(seatBody({})).seats, undefined);
  assert.equal(packFlight(seatBody({ seat: undefined, seats: ["", ""] })).seats, undefined, "empty boxes are not shown");
});

test("seats never reach a proposal and survive a proposal update", () => {
  const proposal = projectProposal(seatBody({ seats: ["12A", "12B"] }));
  assert.equal(JSON.stringify(proposal).includes("12A"), false);
  const pack = seatBody({ seat: undefined, seats: ["12A", "12B", "12C"] });
  const proposalSections = sections().map(section => section.type === "flights"
    ? { ...section, content: { items: [{ ...flight(), seat: undefined, flightNumber: "AW 303" }] } } : section);
  const merged = mergeProposalIntoPack({ ...base, sections: proposalSections }, pack);
  assert.deepEqual(merged.sections[0].content.items[0].seats, ["12A", "12B", "12C"]);
  assert.equal(merged.sections[0].content.items[0].flightNumber, "AW 303");
  assert.equal(travelPlanBodySchema.safeParse(merged).success, true);
});
