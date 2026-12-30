import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createWorkspaceFixture } from "./fixtures/workspace.js";
import { branching } from "../../travel-with-ease-api/src/enquiries/questionnaires/index.js";
import { LOCKED_QUESTION_IDS, applicableAnswers, questionnaireEditIssues, questionnaireModel } from "../../travel-with-ease-api/src/enquiries/answer-edits.js";

const planned = "10000000-0000-4000-8000-000000000003";
const source = path => readFile(new URL(path, import.meta.url), "utf8");

test("the demo questionnaire is complete and valid, so corrections can be tried locally", async () => {
  const fixture = createWorkspaceFixture({ interactivePreview: true });
  const enquiry = await fixture.get(`/api/agent/inquiries/${planned}`);
  const model = questionnaireModel(enquiry.details);
  assert.deepEqual(questionnaireEditIssues(enquiry.details, model, enquiry.details.answers, enquiry.contact), []);
  const form = await fixture.get(`/api/agent/inquiries/${planned}/edit-form`);
  assert.deepEqual(form, { version: 1, questionnaire: { available: true, definition: null }, intake: { available: true, definition: null } });
  // Answers to questions this route does not show are dropped, as on the website.
  const pruned = applicableAnswers(model, { ...enquiry.details.answers, "300000015": "4" });
  assert.equal(pruned["300000015"], undefined);
  assert.deepEqual(pruned, enquiry.details.answers);
});

test("demo corrections apply valid answers and reject invalid ones with the question named", async () => {
  const fixture = createWorkspaceFixture({ interactivePreview: true });
  const enquiry = await fixture.get(`/api/agent/inquiries/${planned}`);
  const base = { expectedVersion: 1, reason: "Traveller confirmed", name: enquiry.contact.name, email: enquiry.contact.email, phone: enquiry.contact.phone };
  const answers = Object.fromEntries(Object.entries(enquiry.details.answers).filter(([id]) => !["476632894", "1078451195", "214964047"].includes(id)));
  await assert.rejects(fixture.patch(`/api/agent/inquiries/${planned}`, { json: { ...base, answers: { ...answers, [branching.serviceRouterQuestionId]: "I’m not sure yet — please guide me" } } }),
    error => error.status === 400 && error.issues.some(issue => issue.field === `answers.${branching.serviceRouterQuestionId}`));
  const saved = await fixture.patch(`/api/agent/inquiries/${planned}`, { json: { ...base, answers: { ...answers, "836507955": "3" }, intake: { enquiryType: "trip", destination: "Pemba", travelTimeframe: "April 2027", travellers: 3, budget: "" } } });
  assert.equal(saved.version, 2);
  assert.equal(saved.details.answers["836507955"], "3");
  assert.equal(saved.details.destination, "Pemba");
  assert.equal(saved.details.answers["476632894"], enquiry.contact.name);
});

test("the edit window reuses the website question fields and keeps the service type fixed", async () => {
  const form = await source("../src/components/EnquiryCorrectionForm.jsx");
  assert.match(form, /import \{ Question \} from "..\/..\/..\/travel-with-ease-web\/src\/components\/EnquiryWizard.jsx"/);
  assert.match(form, /import IntakeQuestionFields from "..\/..\/..\/travel-with-ease-web\/src\/components\/IntakeQuestionFields.jsx"/);
  assert.match(form, /locked\.has\(id\)\) return answers\[id\] === undefined \? null : <dl/);
  assert.match(form, /label="Reason for correction" required/);
  assert.deepEqual(LOCKED_QUESTION_IDS, [branching.serviceRouterQuestionId, branching.notSureQuestionId]);
  const enquiries = await source("../src/components/Enquiries.jsx");
  assert.match(enquiries, /<EnquiryCorrectionForm /);
  assert.match(enquiries, /<dt>\{change\.label\}<\/dt><dd>Before: \{formatEnquiryAnswer\(change\.before\)/);
});
