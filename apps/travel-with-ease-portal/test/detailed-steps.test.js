import test from "node:test";
import assert from "node:assert/strict";
import { includeStep, moveStep, removeStep, separateStep, stepsFor } from "../src/lib/detailedSteps.js";
import { defaultDetailedDefinition, detailedApplicableIds, detailedDefinitionSchema } from "../../travel-with-ease-api/src/enquiries/questionnaires/configuration.js";

const contexts = { planning: { serviceId: "full_planning" }, premium: { serviceId: "premium" }, safe_general: { serviceId: "readiness" }, group: { serviceId: "group" }, package: { packageId: "sample" } };
const asked = definition => Object.fromEntries(Object.entries(contexts).map(([route, context]) => [route, detailedApplicableIds(definition, context, {})]));

test("editing a step for one service only keeps every service's questions and copies no question", () => {
  const before = defaultDetailedDefinition();
  for (const step of before.steps.filter(item => item.routes.length > 1)) {
    for (const route of step.routes) {
      const after = detailedDefinitionSchema.parse(separateStep(before, step.id, route, "step-own"));
      assert.deepEqual(asked(after), asked(before), `${step.id} for ${route}`);
      assert.equal(after.questions.length, before.questions.length);
      assert.deepEqual(stepsFor(after, route).find(item => item.id === "step-own").questionIds, step.questionIds);
      assert.equal(after.steps.find(item => item.id === step.id).routes.includes(route), false);
    }
  }
});

test("Premium can drop a shared step without changing Full Trip Planning", () => {
  const before = defaultDetailedDefinition();
  const after = detailedDefinitionSchema.parse(removeStep(before, "experience", "premium"));
  const experience = before.steps.find(step => step.id === "experience").questionIds;
  assert.equal(asked(after).premium.some(id => experience.includes(id)), false);
  assert.deepEqual(asked(after).planning, asked(before).planning);
  assert.equal(after.questions.length, before.questions.length);
  const restored = detailedDefinitionSchema.parse(includeStep(after, "experience", "premium", true));
  assert.deepEqual(asked(restored), asked(before));
});

test("a step used by one service is removed with questions nobody else asks", () => {
  const definition = defaultDetailedDefinition();
  definition.questions.push({ id: "900000000010", label: "Concierge requests", description: "", type: "TEXT", required: false, options: [] });
  definition.steps.push({ id: "concierge", title: "Concierge", routes: ["premium"], questionIds: ["900000000010"] });
  const after = removeStep(definition, "concierge", "premium");
  assert.equal(after.steps.some(step => step.id === "concierge"), false);
  assert.equal(after.questions.some(question => question.id === "900000000010"), false);
});

test("moving a step swaps it with the same service's neighbour", () => {
  const definition = defaultDetailedDefinition();
  const ids = stepsFor(definition, "group").map(step => step.id);
  const moved = moveStep(definition, ids[2], "group", -1);
  assert.deepEqual(stepsFor(moved, "group").map(step => step.id), [ids[0], ids[2], ids[1], ...ids.slice(3)]);
  assert.equal(moveStep(definition, ids[0], "group", -1), definition);
});
