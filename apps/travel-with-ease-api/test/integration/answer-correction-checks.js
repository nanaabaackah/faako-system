import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import express from "express";
import { enquiriesRoutes } from "../../src/enquiries/routes.js";
import { ROLE_PERMISSIONS } from "../../src/auth/permissions.js";
import { QUESTIONNAIRE_ID, QUESTIONNAIRE_VERSION, applicableQuestionIds, branching, questions } from "../../src/enquiries/questionnaires/index.js";
import { submissionRecord } from "../../src/enquiries/submission.js";
import { LOCKED_QUESTION_IDS } from "../../src/enquiries/answer-edits.js";

const contactIds = ["476632894", "1078451195", "214964047"];

// Staff correct submitted answers against the questionnaire the visitor used,
// through approval, stale-version protection, audit and revision history.
export async function answerCorrectionChecks({ pool, organisationId, staffId }) {
  const contact = { name: "Answer Drill", email: "answer-drill@example.invalid", phone: "+233200000002" };
  const answers = { [branching.serviceRouterQuestionId]: "I want full trip planning (itinerary, accommodation, activities, bookings)" };
  const fixed = { "476632894": contact.name, "1078451195": contact.phone, "214964047": contact.email, "836507955": "2", [branching.visaQuestionId]: "No" };
  for (const id of applicableQuestionIds({}, answers)) {
    const question = questions[id];
    if (answers[id] !== undefined || !(question.required || fixed[id])) continue;
    answers[id] = fixed[id] ?? (question.type === "DATE_RANGE" ? "2028-06-01 to 2028-06-08" : question.type === "CHECKBOX" ? question.options.slice(0, 1)
      : question.type === "MULTIPLE_CHOICE" ? question.options[0] : "Synthetic answer");
  }
  const record = submissionRecord({ submissionId: randomUUID(), questionnaireId: QUESTIONNAIRE_ID, questionnaireVersion: QUESTIONNAIRE_VERSION,
    entryType: "general", sourcePath: "/services", context: {}, answers, contact, consent: true, website: "" });
  const enquiryId = randomUUID();
  await pool.query(`INSERT INTO twe.enquiries (id, organisation_id, kind, status, contact, details, notice_at)
    VALUES ($1, $2, 'personalised', 'new', $3, $4, now())`, [enquiryId, organisationId, record.contact,
    { ...record.details, source: "website_progressive_enquiry", enquiryType: "trip", service: "full_planning", destination: "Accra", travelTimeframe: "June", travellers: 2, budget: "" }]);
  const skip = new Set([...LOCKED_QUESTION_IDS, branching.visaQuestionId, "1997323435"]);
  const question = questions[record.details.applicableQuestionIds.find(id => !skip.has(id) && questions[id].type === "MULTIPLE_CHOICE" && questions[id].options.length > 1 && !questions[id].allowOther)];
  const editable = Object.fromEntries(Object.entries(answers).filter(([id]) => !contactIds.includes(id)));

  const auth = {
    requirePermission: permission => (req, res, next) => ROLE_PERMISSIONS[req.staff.role]?.includes(permission) ? next() : res.sendStatus(403),
    requireMutation: (_req, _res, next) => next(),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.staff = { id: staffId, role: req.headers["x-role"], organisationId }; req.requestId = "answer-drill-" + randomUUID(); next(); });
  app.use("/api/agent/inquiries", enquiriesRoutes({ pool, organisationId, auth }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const call = async (method, suffix, role, json) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/inquiries/${enquiryId}${suffix}`, {
      method, headers: { "content-type": "application/json", "x-role": role }, ...(json ? { body: JSON.stringify(json) } : {}) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const stored = async () => (await pool.query("SELECT version, contact, details FROM twe.enquiries WHERE organisation_id=$1 AND id=$2", [organisationId, enquiryId])).rows[0];
  try {
    const form = await call("GET", "/edit-form", "owner");
    assert.deepEqual(form.body.data.questionnaire, { available: true, definition: null });
    assert.equal(form.body.data.intake.available, true);

    // A valid change applies at once for an approver and keeps the original.
    const valid = await call("PATCH", "", "owner", { expectedVersion: 0, reason: "Traveller confirmed", ...contact, answers: { ...editable, [question.id]: question.options[1] } });
    assert.equal(valid.status, 200);
    let row = await stored();
    assert.equal(Number(row.version), 1);
    assert.equal(row.details.answers[question.id], question.options[1]);
    assert.equal(row.details.answers["476632894"], contact.name);
    const revisions = await pool.query("SELECT version, change_kind, details FROM twe.enquiry_revisions WHERE organisation_id=$1 AND enquiry_id=$2 ORDER BY version", [organisationId, enquiryId]);
    assert.deepEqual(revisions.rows.map(item => item.change_kind), ["original", "staff_correction"]);
    assert.equal(revisions.rows[0].details.answers[question.id], question.options[0]);

    // Invalid answers, a changed service type and a stale version write nothing.
    assert.equal((await call("PATCH", "", "owner", { expectedVersion: 1, reason: "Bad", answers: { ...editable, [question.id]: "Not listed" } })).status, 400);
    assert.equal((await call("PATCH", "", "owner", { expectedVersion: 1, reason: "Bad", answers: { ...editable, [branching.serviceRouterQuestionId]: "I’m not sure yet — please guide me" } })).status, 400);
    assert.equal((await call("PATCH", "", "owner", { expectedVersion: 0, reason: "Stale", answers: editable })).status, 409);
    assert.equal(Number((await stored()).version), 1);

    // A reviewed change shows its diff and applies only when approved.
    const requested = await call("PATCH", "", "editor", { expectedVersion: 1, reason: "Traveller emailed", answers: { ...editable, [question.id]: question.options[0] }, intake: { enquiryType: "trip", destination: "Kumasi", travelTimeframe: "June", travellers: 3, budget: "" } });
    assert.equal(requested.status, 202);
    assert.equal((await stored()).details.destination, "Accra");
    const review = await call("GET", "/corrections", "owner");
    assert.deepEqual(review.body.data.items[0].diff.map(change => [change.label, change.after]), [
      ["Where would you like to go?", "Kumasi"], ["Travellers", "3"], [question.label, question.options[0]],
    ]);
    assert.equal((await call("POST", "/corrections", "owner", { correctionId: requested.body.data.correctionId, decision: "approve" })).status, 200);
    row = await stored();
    assert.equal(row.details.destination, "Kumasi");
    assert.equal(row.details.answers[question.id], question.options[0]);

    // A request overtaken by another change can only be returned, which changes nothing.
    const overtaken = await call("PATCH", "", "editor", { expectedVersion: 2, reason: "Later change", answers: { ...editable, [question.id]: question.options[1] } });
    assert.equal(overtaken.status, 202);
    assert.equal((await call("PATCH", "", "owner", { expectedVersion: 2, reason: "Phone update", ...contact, phone: "+233200000003" })).status, 200);
    assert.equal((await call("POST", "/corrections", "owner", { correctionId: overtaken.body.data.correctionId, decision: "approve" })).status, 409);
    const before = await stored();
    assert.equal((await call("POST", "/corrections", "owner", { correctionId: overtaken.body.data.correctionId, decision: "return" })).status, 200);
    assert.deepEqual(await stored(), before);
    assert.equal(before.details.answers["1078451195"], "+233200000003");
    // Entries in one transaction share a timestamp, so compare them as a set.
    const audits = await pool.query("SELECT action FROM twe.audit_records WHERE organisation_id=$1 AND record_id=$2", [organisationId, enquiryId]);
    assert.deepEqual(audits.rows.map(item => item.action).sort(), ["enquiries.corrected", "enquiries.corrected", "enquiries.corrected",
      "enquiries.correction_approved", "enquiries.correction_requested", "enquiries.correction_requested", "enquiries.correction_returned"]);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}
