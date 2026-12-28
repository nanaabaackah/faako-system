import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import {
  QUESTIONNAIRE_ID, QUESTIONNAIRE_VERSION, applicableQuestionIds,
  questions, sourceQuestionnaires,
} from "../src/enquiries/questionnaires/index.js";
import { defaultDetailedDefinition } from "../src/enquiries/questionnaires/configuration.js";
import { configuredSmartEnquirySchema, smartEnquirySchema, validatedQuestionnaireSnapshot } from "../src/enquiries/questionnaire-validation.js";
import { assertContinuationContext, continuationRecord, submissionRecord } from "../src/enquiries/submission.js";

const fullChoice = "I want full trip planning (itinerary, accommodation, activities, bookings)";
function answerFor(question) {
  if (question.id === "476632894") return "Synthetic Traveller";
  if (question.id === "1078451195") return "+233200000000";
  if (question.id === "214964047") return "synthetic@example.invalid";
  if (question.id === "836507955") return "2";
  if (question.id === "502234433") return "No";
  if (question.id === "300000009") return "Not yet, we need ideas";
  if (question.id === "300000026") return "No, everyone pays their own way";
  if (question.type === "DATE_RANGE") return "2027-06-01 to 2027-06-08";
  if (question.type === "CHECKBOX") return question.options.slice(0, 1);
  if (question.type === "MULTIPLE_CHOICE") return question.options[0];
  return "Synthetic answer";
}
function planningPayload() {
  const answers = { "1428564940": fullChoice };
  for (const id of applicableQuestionIds({}, answers)) {
    if (answers[id] === undefined && (questions[id].required || ["476632894", "1078451195", "214964047"].includes(id))) answers[id] = answerFor(questions[id]);
  }
  return {
    submissionId: randomUUID(), turnstileToken: "", questionnaireId: QUESTIONNAIRE_ID,
    questionnaireVersion: QUESTIONNAIRE_VERSION, entryType: "general", sourcePath: "/services",
    context: {}, answers,
    contact: { name: answers["476632894"], phone: answers["1078451195"], email: answers["214964047"] },
    consent: true, website: "",
  };
}

function groupPayload() {
  const context = { serviceId: "group", serviceTitle: "Group Trip Planning" };
  const answers = {};
  for (const id of applicableQuestionIds(context, answers)) {
    if (id === "300000015") answers[id] = "4";
    else if (id === "300000023") answers[id] = "GHS 10,000";
    else if (questions[id].required || ["476632894", "1078451195", "214964047"].includes(id)) answers[id] = answerFor(questions[id]);
  }
  return {
    ...planningPayload(), entryType: "service", context, answers,
    contact: { name: answers["476632894"], phone: answers["1078451195"], email: answers["214964047"] },
  };
}

test("source inventory retains planning, Start Here and group-lead questions with stable IDs", () => {
  const actual = (source) => source.items.filter((item) => !["PAGE_BREAK", "SECTION_HEADER"].includes(item.type));
  assert.equal(actual(sourceQuestionnaires.fullTripPlanning).length, 29);
  assert.equal(actual(sourceQuestionnaires.startHere).length, 3);
  assert.equal(actual(sourceQuestionnaires.groupTripPlanning).length, 30);
  assert.equal(questions["1444304495"].maxSelections, 3);
  assert.equal(questions["1366732008"].requireAllOptions, true);
  assert.equal(questions["1811901185"].collection, "deferred");
  assert.equal(questions["1811901185"].label, "Do you have any dietary requirements or allergies?");
  assert.equal(questions["180737542"].collection, "deferred");
});

test("group route enforces minimum size, conditional details, budget currency and selection limits", () => {
  const base = groupPayload();
  assert.equal(smartEnquirySchema.safeParse(base).success, true);
  assert.equal(smartEnquirySchema.safeParse({ ...base, answers: { ...base.answers, "300000015": "3" } }).success, false);
  assert.equal(smartEnquirySchema.safeParse({ ...base, answers: { ...base.answers, "300000023": "10000" } }).success, false);
  assert.equal(smartEnquirySchema.safeParse({ ...base, answers: { ...base.answers, "300000019": questions["300000019"].options.slice(0, 4) } }).success, false);

  const destination = { ...base.answers, "300000009": "Yes, we have decided" };
  assert.ok(applicableQuestionIds(base.context, destination).includes("300000010"));
  assert.equal(smartEnquirySchema.safeParse({ ...base, answers: destination }).success, false);
  const destinationComplete = { ...destination, "300000010": "Lisbon" };
  assert.equal(smartEnquirySchema.safeParse({ ...base, answers: destinationComplete }).success, true);

  const sponsored = { ...base.answers, "300000026": "A sponsor, employer or organisation will pay part" };
  assert.ok(applicableQuestionIds(base.context, sponsored).includes("300000027"));
  assert.equal(smartEnquirySchema.safeParse({ ...base, answers: sponsored }).success, false);
});

test("server validates a complete planning route and stores immutable question snapshots", () => {
  const parsed = smartEnquirySchema.parse(planningPayload());
  const snapshot = validatedQuestionnaireSnapshot(parsed);
  assert.equal(snapshot.questionnaireVersion, QUESTIONNAIRE_VERSION);
  assert.ok(snapshot.applicableQuestionIds.includes("1444304495"));
  assert.equal(snapshot.applicableQuestionIds.includes("1811901185"), false);
  assert.equal(snapshot.questionSnapshots["541981576"].label, "Destination(s) you are considering");
  const record = submissionRecord(parsed, () => "2026-11-09T12:00:00.000Z");
  assert.equal(record.details.consentAcknowledgedAt, "2026-11-09T12:00:00.000Z");
  assert.equal(record.details.selectedServiceId, "full_planning");
});

test("server rejects hidden, deferred, excessive and invalid conditional answers", () => {
  const base = planningPayload();
  assert.equal(smartEnquirySchema.safeParse({ ...base, answers: { ...base.answers, "1811901185": "Sensitive health data" } }).success, false);
  assert.equal(smartEnquirySchema.safeParse({ ...base, answers: { ...base.answers, "1444304495": questions["1444304495"].options.slice(0, 4) } }).success, false);
  const visaYes = { ...base.answers, "502234433": "Yes" };
  assert.equal(applicableQuestionIds({}, visaYes).includes("180737542"), false);
  assert.equal(smartEnquirySchema.safeParse({ ...base, answers: visaYes }).success, true);
  assert.equal(smartEnquirySchema.safeParse({ ...base, answers: { ...visaYes, "180737542": "Schengen — expires Aug 2027" } }).success, false);
  const readiness = { ...base, answers: { ...base.answers, "1428564940": "I need general travel advice to get ready (documents, budget, airport flow)" } };
  assert.equal(smartEnquirySchema.safeParse(readiness).success, false);
});

test("not-sure branch requires its decision and package context is paired", () => {
  const base = planningPayload();
  const answers = { "1428564940": "I’m not sure yet — please guide me" };
  for (const id of applicableQuestionIds({}, answers)) if (questions[id].required) answers[id] = answerFor(questions[id]);
  const uncertain = { ...base, answers, contact: { name: answers["476632894"], phone: answers["1078451195"], email: answers["214964047"] } };
  assert.equal(smartEnquirySchema.safeParse(uncertain).success, false);
  assert.equal(smartEnquirySchema.safeParse({ ...base, entryType: "package", context: { packageId: "zanzibar-escape" } }).success, false);
  assert.equal(smartEnquirySchema.safeParse({ ...base, entryType: "service", context: { serviceId: "premium", serviceTitle: "Wrong title" } }).success, false);
});

test("public intake rejects the versioned questionnaire without a private continuation", async (context) => {
  const origin = "http://localhost:4328";
  const writes = [];
  const app = createApp({
    repository: { createNativeEnquiry: async (data) => {
      writes.push(data);
      return { inquiryId: randomUUID(), status: "received", replayed: false };
    } },
    allowedOrigins: [origin],
    logger: { error() {} },
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const post = (body) => fetch(`http://127.0.0.1:${server.address().port}/api/public/enquiries`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });

  assert.equal((await post(planningPayload())).status, 400);
  assert.equal(writes.length, 0);
  const injected = planningPayload();
  injected.answers["1811901185"] = "Sensitive health data";
  assert.equal((await post(injected)).status, 400);
  assert.equal(writes.length, 0);
});

test("continuation endpoints require exact origin and a verified one-time link", async (context) => {
  const origin = "http://localhost:4328";
  const token = "v1." + "x".repeat(100);
  const enquiryId = randomUUID();
  const completions = [];
  let available = true;
  const repository = {
    continuationContext: async (id) => available && id === enquiryId ? {
      inquiryId: id,
      contact: { name: "Synthetic Traveller", phone: "+233200000000", email: "synthetic@example.invalid" },
      entryType: "general", context: {},
    } : null,
    completeEnquiryContinuation: async (id, data) => {
      completions.push({ id, data });
      available = false;
      return { inquiryId: id, status: "completed", replayed: false };
    },
  };
  const app = createApp({
    repository, allowedOrigins: [origin], logger: { error() {} },
    continuationLinks: {
      verify: (candidate) => candidate === token
        ? { enquiryId, expiresAt: "2026-11-27T10:00:00.000Z" }
        : null,
    },
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const post = (path, body, requestOrigin = origin) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: requestOrigin },
    body: JSON.stringify(body),
  });

  assert.equal((await post("/api/public/enquiries/continuation/context", { continuationToken: "invalid" })).status, 410);
  assert.equal((await post("/api/public/enquiries/continuation/context", { continuationToken: token }, "https://attacker.invalid")).status, 403);
  const opened = await post("/api/public/enquiries/continuation/context", { continuationToken: token });
  assert.equal(opened.status, 200);
  assert.equal((await opened.json()).data.contact.email, "synthetic@example.invalid");
  const completion = planningPayload();
  const completed = await post("/api/public/enquiries/continuation/complete", {
    ...completion, continuationToken: token,
  });
  assert.equal(completed.status, 201);
  assert.equal(completions.length, 1);
  assert.equal(completions[0].id, enquiryId);
  assert.equal("continuationToken" in completions[0].data, false);
  assert.equal((await post("/api/public/enquiries/continuation/context", { continuationToken: token })).status, 410);
});

const plannedDetails = {
  source: "website_intake", entryType: "service", sourcePath: "/services",
  selectedServiceId: "full_planning", selectedServiceTitle: "Full Trip Planning",
  submissionId: randomUUID(), submissionFingerprint: "synthetic",
};
const serviceContext = (serviceId, serviceTitle) => ({ serviceId, serviceTitle });

test("a private form may keep, change, first choose or clear the service, and nothing else", () => {
  const rejected = { code: "enquiry_continuation_unavailable" };
  const planned = (data) => () => assertContinuationContext(plannedDetails, data);
  const full = serviceContext("full_planning", "Full Trip Planning");
  const group = serviceContext("group", "Group Trip Planning");
  assert.doesNotThrow(planned({ entryType: "service", context: full }));
  assert.doesNotThrow(planned({ entryType: "service", context: group }));
  assert.doesNotThrow(planned({ entryType: "general", context: {} }));
  assert.throws(planned({ entryType: "general", context: full }), rejected);
  assert.throws(planned({ entryType: "package", context: { packageId: "a", packageTitle: "A" } }), rejected);
  assert.throws(planned({ entryType: "service", context: { ...full, packageId: "a", packageTitle: "A" } }), rejected);

  const general = { entryType: "general" };
  assert.doesNotThrow(() => assertContinuationContext(general, { entryType: "general", context: group }));
  assert.doesNotThrow(() => assertContinuationContext({}, { entryType: "general", context: {} }));
  assert.throws(() => assertContinuationContext(general, { entryType: "service", context: group }), rejected);

  const packaged = { entryType: "package", selectedPackageId: "zanzibar-escape", selectedPackageTitle: "Zanzibar Escape" };
  const context = { packageId: "zanzibar-escape", packageTitle: "Zanzibar Escape" };
  assert.doesNotThrow(() => assertContinuationContext(packaged, { entryType: "package", context }));
  for (const change of [
    { entryType: "package", context: { ...context, packageTitle: "Other" } },
    { entryType: "package", context: { ...context, ...group } },
    { entryType: "general", context: {} }, { entryType: "general", context: group },
  ]) assert.throws(() => assertContinuationContext(packaged, change), rejected);
});

test("a changed service becomes the enquiry's service and keeps the first one for staff", () => {
  const changed = continuationRecord(plannedDetails, smartEnquirySchema.parse(groupPayload()));
  assert.equal(changed.details.selectedServiceId, "group");
  assert.equal(changed.details.initialServiceId, "full_planning");
  assert.equal(changed.details.initialServiceTitle, "Full Trip Planning");
  const same = continuationRecord(plannedDetails, smartEnquirySchema.parse(planningPayload()));
  assert.equal(same.details.selectedServiceId, "full_planning");
  assert.equal("initialServiceId" in same.details, false);
  const first = continuationRecord({ entryType: "general" }, smartEnquirySchema.parse(groupPayload()));
  assert.equal("initialServiceId" in first.details, false);
  // The first choice is stored beside the submission, so retries still match.
  assert.equal(changed.fingerprint, first.fingerprint);
});

test("both built-in and CMS questionnaires accept a newly chosen service on a general enquiry", () => {
  const input = { ...groupPayload(), entryType: "general" };
  assert.equal(smartEnquirySchema.safeParse(input).success, true);
  const definition = defaultDetailedDefinition();
  assert.equal(configuredSmartEnquirySchema(definition, 3).safeParse({ ...input, questionnaireVersion: "cms.3" }).success, true);
});

test("flexible dates keep an optional range and flexibility, and older answers still validate", async () => {
  const { formatTravelDates, parseTravelDates, FLEXIBLE_TRAVEL_DATES } = await import("../src/enquiries/questionnaires/index.js");
  const valid = [
    "2027-06-01 to 2027-06-08", FLEXIBLE_TRAVEL_DATES,
    "Flexible dates: 2027-06-01 to 2027-06-08, ±3 days", "Flexible dates: from 2027-06-01",
    "Flexible dates: until 2027-06-08, ±1 week", "Flexible dates: ±2 weeks",
  ];
  for (const value of valid) assert.equal(formatTravelDates(parseTravelDates(value)), value, value);
  assert.deepEqual(parseTravelDates("Flexible dates: 2027-06-01 to 2027-06-08, ±3 days"), { flexible: true, start: "2027-06-01", end: "2027-06-08", flexibilityDays: 3 });
  const invalid = ["2027-06-08 to 2027-06-01", "Flexible dates: 2027-06-08 to 2027-06-01", "2027-06-01 to ", "Flexible dates: ",
    "Flexible dates: ±4 days", "Flexible dates: from 2027-02-30", "Flexible dates: soon", "flexible dates"];
  for (const value of invalid) assert.equal(parseTravelDates(value), null, value);
  // Both built-in questionnaires and a CMS questionnaire accept the same shapes.
  const definition = defaultDetailedDefinition();
  for (const [payload, id] of [[planningPayload(), "2025794352"], [groupPayload(), "300000011"]]) {
    assert.ok(id in payload.answers, id);
    for (const value of valid) {
      const input = { ...payload, answers: { ...payload.answers, [id]: value } };
      assert.equal(smartEnquirySchema.safeParse(input).success, true, value);
      assert.equal(configuredSmartEnquirySchema(definition, 3).safeParse({ ...input, questionnaireVersion: "cms.3" }).success, true, value);
    }
    for (const value of invalid) assert.equal(smartEnquirySchema.safeParse({ ...payload, answers: { ...payload.answers, [id]: value } }).success, false, value);
  }
});

test("client emails show flexible dates and their range, and hide flexible dates without one", async () => {
  const { tripLine } = await import("../src/notifications/trip-details.js");
  const line = dates => tripLine({ destination: "Lisbon", dates, travellers: 2 });
  assert.equal(line("2027-02-12 to 2027-02-19"), "Lisbon · 12–19 Feb 2027 · 2 travellers");
  assert.equal(line("Flexible dates: 2027-02-12 to 2027-02-19, ±3 days"), "Lisbon · 12–19 Feb 2027 (flexible, ±3 days) · 2 travellers");
  assert.equal(line("Flexible dates: from 2027-02-12"), "Lisbon · from 12 Feb 2027 (flexible) · 2 travellers");
  assert.equal(line("Flexible dates"), "Lisbon · 2 travellers");
  assert.equal(line("Flexible dates: ±1 week"), "Lisbon · 2 travellers");
  assert.equal(line("Summer 2027"), "Lisbon · Summer 2027 · 2 travellers");
});
