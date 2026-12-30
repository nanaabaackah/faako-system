import test from "node:test";
import assert from "node:assert/strict";
import { chosenOptionIds, conversionSummary, packBodyFromProposal, packOutstanding } from "../src/travel-plans/conversion.js";
import { travelPlanBodySchema } from "../src/travel-plans/schema.js";

const id = n => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const option = (n, name) => ({ id: id(n), name, recommended: n === 1, lines: [{ id: id(n + 50), label: "Package", amountMinor: 100000 * n, quantity: 1 }] });
const place = (location, dateTime) => ({ location, dateTime });
const proposal = () => travelPlanBodySchema.parse({
  schemaVersion: 1,
  trip: { title: "Synthetic Accra", destination: "Accra", startDate: "2027-03-01", endDate: "2027-03-05", currency: "GHS" },
  cover: { layout: "editorial", headline: "Accra", heroMediaId: null },
  sections: [
    { id: id(90), type: "flights", title: "Flights", visible: true, layout: "tickets", content: { items: [
      { id: id(91), carrier: "Synthetic Air", departure: place("London", "2027-03-01T09:00:00Z"), arrival: place("Accra", "2027-03-01T15:00:00Z"), bookingReference: "ABC123" },
      { id: id(92), carrier: "Synthetic Air", departure: place("Accra", "2027-03-05T18:00:00Z"), arrival: place("London", "2027-03-06T00:00:00Z") },
    ] } },
    { id: id(93), type: "accommodation", title: "Where you'll stay", visible: true, layout: "feature_grid", content: { items: [
      { id: id(94), name: "Synthetic Hotel", location: "Accra", checkIn: "2027-03-01", checkOut: "2027-03-05" },
    ] } },
    { id: id(95), type: "budget", title: "Pricing", visible: true, layout: "comparison", content: { currency: "GHS", basis: "per_person", options: [option(1, "Classic"), option(2, "Comfort"), option(3, "Luxury")] } },
    { id: id(96), type: "packing", title: "Packing list", visible: false, layout: "checklist", content: { groups: [] } },
  ],
  closing: { visible: true, heading: "Ready", message: "Confirm the next step.", action: "confirm", mediaId: null },
});
const budgetNames = body => body.sections.find(section => section.type === "budget").content.options.map(item => item.name);

test("only options chosen by accepting participants move into the pack", () => {
  const decisions = [
    { name: "Ama", decision: "accepted", selected_option_id: id(2) },
    { name: "Kofi", decision: "accepted", selected_option_id: id(2) },
    { name: "Esi", decision: "changes_requested", selected_option_id: null },
  ];
  assert.deepEqual(chosenOptionIds(decisions), [id(2)]);
  const pack = packBodyFromProposal(proposal(), chosenOptionIds(decisions));
  assert.deepEqual(budgetNames(pack), ["Comfort"]);
  assert.equal(pack.sections.find(section => section.type === "budget").content.options[0].recommended, true);
  assert.deepEqual(travelPlanBodySchema.parse(pack), pack);
});

test("a group choosing different options keeps each chosen option", () => {
  const pack = packBodyFromProposal(proposal(), chosenOptionIds([
    { decision: "accepted", selected_option_id: id(1) }, { decision: "accepted", selected_option_id: id(3) },
  ]));
  assert.deepEqual(budgetNames(pack), ["Classic", "Luxury"]);
});

test("with no recorded choice the proposal is unchanged and staff are asked to keep one option", () => {
  const body = proposal();
  assert.equal(packBodyFromProposal(body, []), body);
  assert.deepEqual(packOutstanding(body).map(item => item.key), ["flights", "accommodation", "pricing"]);
  assert.equal(packOutstanding(body)[0].label, "1 flight without a booking reference");
});

test("the conversion summary lists what moves, what is left out and what is missing", () => {
  const summary = conversionSummary(proposal(), [{ name: "Ama", decision: "accepted", selected_option_id: id(1) }]);
  assert.deepEqual(summary.carried, { travellers: ["Ama"], sections: ["Flights", "Where you'll stay", "Pricing"], options: ["Classic"] });
  assert.deepEqual(summary.excluded, { options: ["Comfort", "Luxury"], hiddenSections: ["Packing list"] });
  assert.deepEqual(summary.outstanding.map(item => item.key), ["flights", "accommodation"]);
});
