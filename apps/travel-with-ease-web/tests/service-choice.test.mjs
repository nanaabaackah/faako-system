import test from "node:test";
import assert from "node:assert/strict";
import approved from "../content/approved-public-release.json" with { type: "json" };
import { applyDisplayCurrency, refreshDisplayCurrency } from "../src/lib/currency-display.js";
import { publishedServiceChoices } from "../src/lib/enquiry-catalogue.js";
import { HELP_CHOICE, NOT_SURE_ANSWER, answersWithService, choicesForEntry, entryWithService, serviceChoices } from "../src/lib/service-choice.js";
import { applicableQuestionIds, branching, questionnaireRoute } from "../../travel-with-ease-api/src/enquiries/questionnaires/index.js";

const choices = serviceChoices(approved.pages.services);
const general = { entryType: "general", context: {} };
const planned = { entryType: "service", context: { serviceId: "full_planning", serviceTitle: "Full Trip Planning" } };

test("questionnaire services repeat the published Services names, fees and descriptions", () => {
  assert.deepEqual(choices.map(({ title, fee }) => [title, fee].join(" · ")), approved.pages.services.entries.map(entry => entry.heading));
  assert.deepEqual(choices.map(item => item.id), ["readiness", "full_planning", "premium", "group"]);
  assert.ok(choices.every(item => item.text));
  assert.deepEqual(publishedServiceChoices(), choices);
  const [unpriced] = serviceChoices({ entries: [{ heading: "Premium Concierge", text: "Text", serviceSlug: "premium-concierge" }] });
  assert.equal(unpriced.fee, "");
  assert.deepEqual(serviceChoices(null), []);
});

test("packages and unpublished services skip the choice; a saved service is never lost", () => {
  assert.equal(choicesForEntry(general, choices).length, 4);
  assert.deepEqual(choicesForEntry({ entryType: "package", context: { packageId: "a", packageTitle: "A" } }, choices), []);
  assert.deepEqual(choicesForEntry(planned, []), []);
  const others = choices.filter(item => item.id !== "full_planning");
  assert.equal(choicesForEntry(planned, others).at(-1).title, "Full Trip Planning");
});

test("the chosen service decides the questions and the approved title sent to the API", () => {
  const routes = { readiness: "safe_general", full_planning: "planning", premium: "planning", group: "group" };
  for (const [id, route] of Object.entries(routes)) {
    const entry = entryWithService(general, id);
    assert.equal(entry.entryType, "general");
    assert.ok(entry.context.serviceTitle);
    assert.equal(questionnaireRoute(entry.context, {}), route);
  }
  assert.equal(entryWithService(planned, "group").entryType, "service");
});

test("help me choose clears the service and goes straight to the guiding question", () => {
  const entry = entryWithService(planned, HELP_CHOICE);
  assert.deepEqual(entry, general);
  const answers = answersWithService({}, HELP_CHOICE);
  assert.equal(answers[branching.serviceRouterQuestionId], NOT_SURE_ANSWER);
  assert.ok(applicableQuestionIds(entry.context, answers).includes(branching.notSureQuestionId));
  assert.deepEqual(answersWithService(answers, "premium"), {});
});

test("prices added after load take the currency already applied by the footer", () => {
  const price = { textContent: "" }, original = { hidden: true };
  const element = {
    querySelector: selector => selector === "[data-money-value]" ? price : original,
    getAttribute: name => name === "data-ghs-label" ? "GH₵400" : "40000",
  };
  const page = items => ({ querySelectorAll: selector => selector === "[data-twe-money]" ? items : [] });
  applyDisplayCurrency(page([]), "USD", "0.08");
  refreshDisplayCurrency(page([element]));
  assert.equal(price.textContent, "≈ USD 32.00");
  assert.equal(original.hidden, false);
  applyDisplayCurrency(page([element]));
  refreshDisplayCurrency(page([element]));
  assert.equal(price.textContent, "GH₵400");
});
