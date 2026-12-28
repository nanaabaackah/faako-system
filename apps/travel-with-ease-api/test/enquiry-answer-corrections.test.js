import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import express from "express";
import { enquiriesRoutes } from "../src/enquiries/routes.js";
import { ROLE_PERMISSIONS } from "../src/auth/permissions.js";
import { QUESTIONNAIRE_ID, QUESTIONNAIRE_VERSION, applicableQuestionIds, branching, questions } from "../src/enquiries/questionnaires/index.js";
import { defaultDetailedDefinition } from "../src/enquiries/questionnaires/configuration.js";
import { defaultIntakeDefinition } from "../src/enquiries/intake-definition.js";
import { submissionRecord } from "../src/enquiries/submission.js";
import {
  LOCKED_QUESTION_IDS, answeredContext, correctionChanges, questionnaireModel,
} from "../src/enquiries/answer-edits.js";

const organisation = "10000000-0000-4000-8000-000000000001";
const enquiry = "10000000-0000-4000-8000-000000000002";
const owner = "10000000-0000-4000-8000-000000000003";
const editor = "10000000-0000-4000-8000-000000000005";
const fullChoice = "I want full trip planning (itinerary, accommodation, activities, bookings)";
const contactAnswers = { "476632894": "Synthetic Traveller", "1078451195": "+233200000000", "214964047": "synthetic@example.invalid" };

function answerFor(question) {
  if (contactAnswers[question.id]) return contactAnswers[question.id];
  if (question.id === "836507955") return "2";
  if (question.id === branching.visaQuestionId) return "No";
  if (question.type === "DATE_RANGE") return "2027-06-01 to 2027-06-08";
  if (question.type === "CHECKBOX") return question.options.slice(0, 1);
  if (question.type === "MULTIPLE_CHOICE") return question.options[0];
  return "Synthetic answer";
}

// A complete, valid built-in questionnaire as the website would store it.
function plannedRecord() {
  const answers = { [branching.serviceRouterQuestionId]: fullChoice };
  for (const id of applicableQuestionIds({}, answers)) {
    if (answers[id] === undefined && (questions[id].required || contactAnswers[id])) answers[id] = answerFor(questions[id]);
  }
  const record = submissionRecord({
    submissionId: randomUUID(), questionnaireId: QUESTIONNAIRE_ID, questionnaireVersion: QUESTIONNAIRE_VERSION,
    entryType: "general", sourcePath: "/services", context: {}, answers,
    contact: { name: contactAnswers["476632894"], phone: contactAnswers["1078451195"], email: contactAnswers["214964047"] },
    consent: true, website: "",
  });
  return { id: enquiry, kind: record.kind, status: "new", contact: record.contact, details: record.details,
    created_at: new Date("2026-12-01T00:00:00Z"), updated_at: new Date("2026-12-01T00:00:00Z"), archived_at: null, version: 3 };
}

function intakeRecord() {
  const definition = withCustomQuestion(defaultIntakeDefinition());
  return { id: enquiry, kind: "personalised", status: "new",
    contact: { name: "Synthetic Traveller", email: "synthetic@example.invalid", phone: "+233200000000" },
    details: { source: "website_intake", entryType: "general", enquiryType: definition.core[0].options[0].value, service: "not_sure",
      destination: "Synthetic coast", travelTimeframe: "Next spring", travellers: 2, budget: "",
      intakeSnapshot: { formId: "twe-initial-enquiry", version: 4, title: definition.title, core: [], additional: [
        { id: "custom_occasion", label: "Occasion", type: "select", answer: "birthday", options: [{ value: "birthday", label: "Birthday" }] },
      ] } },
    created_at: new Date("2026-12-01T00:00:00Z"), updated_at: new Date("2026-12-01T00:00:00Z"), archived_at: null, version: 1 };
}

function withCustomQuestion(definition) {
  return { ...definition, additional: [{ id: "custom_occasion", label: "Occasion", description: "", type: "select", required: true,
    entries: ["general", "service", "package"], options: [{ value: "birthday", label: "Birthday" }, { value: "anniversary", label: "Anniversary" }] }] };
}

// A question on the planning route that changes nothing else when edited.
function plainChoiceQuestion(details) {
  const skip = new Set([...LOCKED_QUESTION_IDS, branching.visaQuestionId, "1997323435"]);
  const id = details.applicableQuestionIds.find(item => !skip.has(item) && questions[item].type === "MULTIPLE_CHOICE" && questions[item].options.length > 1 && !questions[item].allowOther);
  return questions[id];
}

async function harness(context, initial, { forms } = {}) {
  let current = structuredClone(initial);
  let pending;
  const history = [];
  const audits = [];
  const formQueries = [];
  const client = {
    async query(sql, values) {
      if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return { rows: [] };
      if (sql.includes("FROM twe.enquiries") && sql.includes("FOR UPDATE"))
        return { rows: values[0] === organisation && values[1] === enquiry && (values.length === 2 || values[2] === current.version) ? [structuredClone(current)] : [] };
      if (sql.includes("INSERT INTO twe.enquiry_correction_requests")) {
        if (pending?.status === "pending") return { rows: [] };
        pending = { id: values[0], base_version: values[3], base_fingerprint: values[4], changes: structuredClone(values[5]), reason: values[6], requested_by: values[7], status: "pending" };
        return { rows: [{ id: pending.id }] };
      }
      if (sql.includes("FROM twe.enquiry_correction_requests"))
        return { rows: pending?.status === "pending" && values[2] === pending.id ? [structuredClone(pending)] : [] };
      if (sql.includes("INSERT INTO twe.enquiry_revisions")) { history.push(structuredClone(values)); return { rows: [], rowCount: 1 }; }
      if (sql.includes("UPDATE twe.enquiries SET contact")) {
        assert.equal(values[5], current.version);
        current = { ...current, version: values[2], contact: structuredClone(values[3]), details: structuredClone(values[4]) };
        return { rows: [structuredClone(current)], rowCount: 1 };
      }
      if (sql.includes("UPDATE twe.enquiry_correction_requests")) { pending.status = values[3]; return { rows: [], rowCount: 1 }; }
      if (sql.includes("INSERT INTO twe.review_notification_outbox")) return { rows: [], rowCount: 1 };
      if (sql.includes("INSERT INTO twe.audit_records")) { audits.push(values.length === 6 ? values[3] : sql.match(/'([a-z_.]+)'/)[1]); return { rows: [], rowCount: 1 }; }
      throw new Error("Unexpected correction query: " + sql);
    },
    release() {},
  };
  const pool = {
    connect: async () => client,
    async query(sql, values) {
      if (sql.includes("FROM twe.enquiry_correction_requests"))
        return { rows: pending ? [{ ...structuredClone(pending), requested_at: new Date(), decided_at: null }] : [] };
      if (sql.includes("FROM twe.enquiries")) return { rows: values[1] === enquiry ? [structuredClone(current)] : [] };
      throw new Error("Unexpected pool query: " + sql);
    },
  };
  const formStub = forms && Object.fromEntries(Object.entries(forms).map(([key, versions]) => [key, {
    async version(version) {
      formQueries.push([key, version]);
      if (!versions[version]) throw Object.assign(new Error("Form version is unavailable."), { status: 404 });
      return { version, definition: versions[version] };
    },
  }]));
  const auth = {
    requirePermission: permission => (req, res, next) => ROLE_PERMISSIONS[req.staff.role]?.includes(permission) ? next() : res.sendStatus(403),
    requireMutation: (req, res, next) => req.headers["x-csrf-token"] === "synthetic-csrf" ? next() : res.sendStatus(403),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.headers["x-role"] || "owner";
    req.staff = { id: role === "editor" ? editor : owner, role, organisationId: organisation };
    req.requestId = "answer-correction-test";
    next();
  });
  app.use("/api/agent/inquiries", enquiriesRoutes({ pool, organisationId: organisation, auth, forms: formStub }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => { server.closeAllConnections(); server.close(); });
  const base = "http://127.0.0.1:" + server.address().port + "/api/agent/inquiries/" + enquiry;
  const call = async (method, suffix, role, json) => {
    const response = await fetch(base + suffix, { method, headers: { "content-type": "application/json", "x-role": role, "x-csrf-token": "synthetic-csrf" }, ...(json ? { body: JSON.stringify(json) } : {}) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  return { call, history, audits, formQueries, get current() { return current; }, get pending() { return pending; }, set version(value) { current.version = value; } };
}

const contactEdit = record => ({ name: record.contact.name, email: record.contact.email, phone: record.contact.phone });
const editableAnswers = details => Object.fromEntries(Object.entries(details.answers).filter(([id]) => !Object.keys(contactAnswers).includes(id)));

test("the built-in questionnaire is rebuilt under the context it was answered in", () => {
  const record = plannedRecord();
  assert.deepEqual(answeredContext(record.details), {});
  assert.deepEqual(questionnaireModel(record.details).applicable(record.details.answers), record.details.applicableQuestionIds);
  const preset = { ...record.details, selectedServiceId: "group", selectedServiceTitle: "Group Trip Planning", applicableQuestionIds: ["300000009"] };
  assert.deepEqual(answeredContext(preset), { serviceId: "group", serviceTitle: "Group Trip Planning" });
});

test("a valid answer correction applies, keeps the original and refreshes the question snapshot", async (context) => {
  const record = plannedRecord();
  const question = plainChoiceQuestion(record.details);
  const api = await harness(context, record);
  const answers = { ...editableAnswers(record.details), [question.id]: question.options[1] };
  const result = await api.call("PATCH", "", "owner", { expectedVersion: 3, reason: "Traveller confirmed by phone", ...contactEdit(record), answers });
  assert.equal(result.status, 200);
  assert.equal(api.current.version, 4);
  assert.equal(api.current.details.answers[question.id], question.options[1]);
  // Contact answers stay in step with the contact details.
  assert.equal(api.current.details.answers["476632894"], record.contact.name);
  assert.equal(api.current.details.questionnaireVersion, QUESTIONNAIRE_VERSION);
  assert.deepEqual(api.current.details.applicableQuestionIds, record.details.applicableQuestionIds);
  assert.equal(api.history.length, 2);
  assert.equal(api.history[0][4].answers[question.id], question.options[0]);
  assert.deepEqual(api.audits, ["enquiries.corrected"]);
});

test("an invalid answer or a changed service type is rejected and nothing is written", async (context) => {
  const record = plannedRecord();
  const question = plainChoiceQuestion(record.details);
  const api = await harness(context, record);
  const answers = editableAnswers(record.details);
  const invalid = await api.call("PATCH", "", "owner", { expectedVersion: 3, reason: "Correction", answers: { ...answers, [question.id]: "Not a listed option" } });
  assert.equal(invalid.status, 400);
  assert.deepEqual(invalid.body.error.issues.map(item => item.field), [`answers.${question.id}`]);
  const required = questions[record.details.applicableQuestionIds.find(id => questions[id].required && !Object.keys(contactAnswers).includes(id) && !LOCKED_QUESTION_IDS.includes(id))];
  const missing = { ...answers };
  delete missing[required.id];
  const empty = await api.call("PATCH", "", "owner", { expectedVersion: 3, reason: "Correction", answers: missing });
  assert.equal(empty.status, 400);
  assert.ok(empty.body.error.issues.some(item => item.field === `answers.${required.id}` && item.message === "This question is required."));
  const service = await api.call("PATCH", "", "owner", { expectedVersion: 3, reason: "Correction", answers: { ...answers, [branching.serviceRouterQuestionId]: "I need general travel advice to get ready (documents, budget, airport flow)" } });
  assert.equal(service.status, 400);
  assert.ok(service.body.error.issues.some(item => item.field === `answers.${branching.serviceRouterQuestionId}` && /service type/.test(item.message)));
  const hidden = await api.call("PATCH", "", "owner", { expectedVersion: 3, reason: "Correction", answers: { ...answers, "300000015": "4" } });
  assert.equal(hidden.status, 400);
  assert.equal(api.current.version, 3);
  assert.equal(api.history.length, 0);
  assert.deepEqual(api.audits, []);
});

test("a stale version is rejected before any change is made", async (context) => {
  const record = plannedRecord();
  const question = plainChoiceQuestion(record.details);
  const api = await harness(context, record);
  const answers = { ...editableAnswers(record.details), [question.id]: question.options[1] };
  const stale = await api.call("PATCH", "", "owner", { expectedVersion: 2, reason: "Correction", answers });
  assert.equal(stale.status, 409);
  assert.equal(api.current.details.answers[question.id], question.options[0]);
});

test("a reviewed answer correction shows a labelled diff, applies on approval and stays untouched on return", async (context) => {
  const record = plannedRecord();
  const question = plainChoiceQuestion(record.details);
  const api = await harness(context, record);
  const answers = { ...editableAnswers(record.details), [question.id]: question.options[1] };
  const submitted = await api.call("PATCH", "", "editor", { expectedVersion: 3, reason: "Traveller emailed a change", answers });
  assert.equal(submitted.status, 202);
  assert.equal(api.current.details.answers[question.id], question.options[0]);
  const review = await api.call("GET", "/corrections", "owner");
  assert.deepEqual(review.body.data.items[0].diff, [{ key: `answers.${question.id}`, label: question.label, before: question.options[0], after: question.options[1] }]);
  const approved = await api.call("POST", "/corrections", "owner", { correctionId: submitted.body.data.correctionId, decision: "approve" });
  assert.equal(approved.status, 200);
  assert.equal(api.current.details.answers[question.id], question.options[1]);
  assert.equal(api.current.version, 4);

  const again = await api.call("PATCH", "", "editor", { expectedVersion: 4, reason: "Second change", answers: { ...answers, [question.id]: question.options[0] } });
  assert.equal(again.status, 202);
  api.version = 5;
  const staleApproval = await api.call("POST", "/corrections", "owner", { correctionId: again.body.data.correctionId, decision: "approve" });
  assert.equal(staleApproval.status, 409);
  const returned = await api.call("POST", "/corrections", "owner", { correctionId: again.body.data.correctionId, decision: "return" });
  assert.equal(returned.status, 200);
  assert.equal(api.pending.status, "returned");
  assert.equal(api.current.details.answers[question.id], question.options[1]);
});

test("first-enquiry answers are corrected against the form version the visitor used", async (context) => {
  const record = intakeRecord();
  const api = await harness(context, record, { forms: { intake: { 4: withCustomQuestion(defaultIntakeDefinition()) }, detailed: {} } });
  const form = await api.call("GET", "/edit-form", "owner");
  assert.equal(form.status, 200);
  assert.equal(form.body.data.questionnaire, null);
  assert.equal(form.body.data.intake.available, true);
  assert.equal(form.body.data.intake.definition.additional[0].id, "custom_occasion");
  const intake = { enquiryType: record.details.enquiryType, destination: "Synthetic mountains", travelTimeframe: "Next spring", travellers: 3, budget: "GHS 20,000" };
  const invalid = await api.call("PATCH", "", "owner", { expectedVersion: 1, reason: "Correction", intake: { ...intake, additionalAnswers: { custom_occasion: "graduation" } } });
  assert.equal(invalid.status, 400);
  assert.deepEqual(invalid.body.error.issues.map(item => item.field), ["intake.additionalAnswers.custom_occasion"]);
  const tooMany = await api.call("PATCH", "", "owner", { expectedVersion: 1, reason: "Correction", intake: { ...intake, travellers: 0 } });
  assert.equal(tooMany.status, 400);
  const saved = await api.call("PATCH", "", "owner", { expectedVersion: 1, reason: "Traveller changed plans", intake: { ...intake, additionalAnswers: { custom_occasion: "anniversary" } } });
  assert.equal(saved.status, 200);
  assert.equal(api.current.details.destination, "Synthetic mountains");
  assert.equal(api.current.details.travellers, 3);
  assert.equal(api.current.details.service, "not_sure");
  assert.deepEqual(api.current.details.intakeSnapshot.additional.map(field => field.answer), ["anniversary"]);
  assert.deepEqual(api.formQueries.at(-1), ["intake", 4]);
  const changes = correctionChanges(record, api.current).map(change => [change.label, change.before, change.after]);
  assert.deepEqual(changes, [
    ["Where would you like to go?", "Synthetic coast", "Synthetic mountains"],
    ["Travellers", "2", "3"],
    ["Approximate total budget (optional)", "", "GHS 20,000"],
    ["Occasion", ["Birthday"], ["Anniversary"]],
  ]);
});

test("CMS questionnaire answers use their version, and unavailable versions stay read-only", async (context) => {
  const record = plannedRecord();
  record.details.questionnaireVersion = "cms.2";
  const question = plainChoiceQuestion(record.details);
  const api = await harness(context, record, { forms: { intake: {}, detailed: { 2: defaultDetailedDefinition() } } });
  const form = await api.call("GET", "/edit-form", "owner");
  assert.equal(form.body.data.questionnaire.available, true);
  assert.ok(form.body.data.questionnaire.definition.steps.length > 0);
  const answers = { ...editableAnswers(record.details), [question.id]: question.options[1] };
  const saved = await api.call("PATCH", "", "owner", { expectedVersion: 3, reason: "Correction", answers });
  assert.equal(saved.status, 200);
  assert.deepEqual(api.formQueries.at(-1), ["detailed", 2]);

  const older = plannedRecord();
  older.details.questionnaireVersion = "cms.9";
  const unavailable = await harness(context, older, { forms: { intake: {}, detailed: {} } });
  assert.equal((await unavailable.call("GET", "/edit-form", "owner")).body.data.questionnaire.available, false);
  const refused = await unavailable.call("PATCH", "", "owner", { expectedVersion: 3, reason: "Correction", answers: editableAnswers(older.details) });
  assert.equal(refused.status, 400);
  assert.equal(refused.body.error.issues[0].field, "answers");
  const contactOnly = await unavailable.call("PATCH", "", "owner", { expectedVersion: 3, reason: "New phone", ...contactEdit(older), phone: "+233200000001" });
  assert.equal(contactOnly.status, 200);
  assert.equal(unavailable.current.details.answers["1078451195"], "+233200000001");
});
