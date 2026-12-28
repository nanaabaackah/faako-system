import test from "node:test";
import assert from "node:assert/strict";
import { enquiryTrip } from "../src/lib/enquiryTrip.js";

const contact = { name: "Synthetic Traveller" };

test("a proposal starts with what the client asked for in the first enquiry", () => {
  assert.deepEqual(enquiryTrip({ contact, service: "Full Trip Planning", details: { destination: "Lisbon", travelTimeframe: "2027-02-12 to 2027-02-19", travellers: 4 } }), {
    trip: { title: "Lisbon trip", destination: "Lisbon", startDate: "2027-02-12", endDate: "2027-02-19", travellerCount: 4, travellerLabel: "Synthetic Traveller" },
    summary: "Full Trip Planning · 12–19 Feb 2027 · 4 travellers",
  });
});

test("the detailed questionnaire outranks the first enquiry for individuals and groups", () => {
  const first = { destination: "Europe", travelTimeframe: "Summer", travellers: 1 };
  const individual = enquiryTrip({ contact, details: { ...first, answers: { "541981576": "Nairobi, Kenya", "2025794352": "2027-06-01 to 2027-06-08", "836507955": "2" } } });
  assert.deepEqual([individual.trip.title, individual.trip.startDate, individual.trip.travellerCount], ["Trip to Nairobi, Kenya", "2027-06-01", 2]);
  const group = enquiryTrip({ contact, details: { ...first, answers: { "300000010": "Zanzibar", "300000011": "Flexible dates", "300000015": "12" } } });
  assert.deepEqual([group.trip.destination, group.trip.startDate, group.trip.travellerCount], ["Zanzibar", undefined, 12]);
  assert.equal(group.summary, "Flexible dates · 12 travellers");
});

test("unclear answers are shown to staff but never guessed", () => {
  const unsure = enquiryTrip({ contact, details: { destination: "Help me choose", travelTimeframe: "2027-02-19 to 2027-02-12", travellers: "a few" } });
  assert.deepEqual(unsure.trip, { title: "Trip for Synthetic Traveller", travellerLabel: "Synthetic Traveller" });
  assert.deepEqual(enquiryTrip({ contact: {}, details: { summary: "Phone call" } }), { trip: { travellerLabel: "" }, summary: "" });
  assert.equal(enquiryTrip({ contact, package: "Zanzibar Escape", details: { destination: "Zanzibar" } }).trip.title, "Zanzibar Escape");
});

test("only group enquiries are group trips; packages and every other service are not", async () => {
  const { isGroupTrip } = await import("../src/lib/enquiryTrip.js");
  assert.equal(isGroupTrip({ serviceId: "group" }), true);
  for (const serviceId of ["full_planning", "premium", "readiness", null, undefined]) assert.equal(isGroupTrip({ serviceId, packageId: "pkg" }), false);
  assert.equal(isGroupTrip(null), false);
});

test("flexible dates show their range and flexibility, and a flexible range still fills the plan", async () => {
  const { formatEnquiryAnswer } = await import("../src/lib/enquiryView.js");
  assert.equal(formatEnquiryAnswer("Flexible dates"), "Flexible dates");
  assert.match(formatEnquiryAnswer("Flexible dates: 2027-02-12 to 2027-02-19, ±3 days"), /^12 Feb 2027 – 19 Feb 2027 \(flexible, ±3 days\)$/);
  assert.match(formatEnquiryAnswer("Flexible dates: until 2027-02-19"), /^until 19 Feb 2027 \(flexible\)$/);
  assert.match(formatEnquiryAnswer("2027-02-12 to 2027-02-19"), /^12 Feb 2027 – 19 Feb 2027$/);
  const flexible = enquiryTrip({ contact, details: { answers: { "2025794352": "Flexible dates: 2027-06-01 to 2027-06-08, ±3 days" } } });
  assert.deepEqual([flexible.trip.startDate, flexible.trip.endDate], ["2027-06-01", "2027-06-08"]);
  assert.match(flexible.summary, /\(flexible, ±3 days\)/);
  const open = enquiryTrip({ contact, details: { answers: { "300000011": "Flexible dates: from 2027-06-01" } } });
  assert.equal(open.trip.startDate, undefined);
  assert.match(open.summary, /^from .*\(flexible\)$/);
});
