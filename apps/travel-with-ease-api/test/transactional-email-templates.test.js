import test from "node:test";
import assert from "node:assert/strict";
import { EmailTemplates } from "../src/notifications/templates.js";
import { proposalDeliveryTemplate, proposalSubject, proposalVerificationTemplate, travelPackDeliveryTemplate } from "../src/notifications/enquiry-template.js";
import { renderEmailTemplate } from "../src/notifications/template-catalogue.js";
import {
  activeTransactionalCopy, effectiveTransactionalCopy, transactionalCopySchema, transactionalDefaults, transactionalTemplateOptions,
} from "../src/notifications/transactional-templates.js";
import { subjectFor } from "../src/notifications/trip-details.js";

const organisationId = "10000000-0000-4000-8000-000000000001";
const actor = { id: "20000000-0000-4000-8000-000000000001", role: "owner", organisationId };
const sample = { name: "Ama Mensah", destination: "Lisbon", startDate: "2027-02-12", endDate: "2027-02-19", url: "https://travelwitheasegh.com/proposal#access=secret" };

test("default wording is exactly what was sent before the emails became editable", () => {
  for (const destination of ["Lisbon", "Istanbul, Türkiye", ""]) for (const name of ["Ama Mensah", "", "Mrs Mensah"]) for (const updated of [false, true]) {
    assert.equal(proposalSubject({ name, destination, updated }), subjectFor(destination, "proposal", name, { updated }));
  }
  const proposal = proposalDeliveryTemplate({ ...sample, openUntil: "27 February 2027" });
  assert.equal(proposal.subject, "Your Lisbon proposal, Ama");
  assert.match(proposal.text, /Your Lisbon proposal is ready\./);
  assert.match(proposalDeliveryTemplate({ ...sample, updated: true }).text, /We’ve updated your Lisbon proposal\./);
  const code = proposalVerificationTemplate({ ...sample, code: "123456", pack: true });
  assert.equal(code.subject, "Your verification code, Ama");
  assert.match(code.text, /Your code: 123456/);
  assert.match(code.text, /open your Lisbon travel pack\. It works once, for 10 minutes/);
});

test("saved wording is used, while links, expiry and small print stay system-owned", () => {
  const copy = { ...transactionalDefaults["travel-pack-client"], subject: "{{firstName}}, your {{travelPack}} awaits", message: "Hello {{customer}}, it’s all here.", ctaLabel: "See my pack" };
  const pack = travelPackDeliveryTemplate({ ...sample, accessUntil: "19 March 2027", copy });
  assert.equal(pack.subject, "Ama, your Lisbon travel pack awaits");
  assert.match(pack.text, /Hello Ama Mensah, it’s all here\./);
  assert.match(pack.text, /See my pack: https:\/\/travelwitheasegh\.com\/proposal#access=secret/);
  assert.match(pack.text, /You can open it until 19 March 2027\./);
  assert.match(pack.text, /This private link is just for you/);
  // No usable first name: the name and its comma go, nothing reads ", ,".
  assert.equal(travelPackDeliveryTemplate({ ...sample, name: "", accessUntil: "x", copy: transactionalDefaults["travel-pack-client"] }).subject, "Your Lisbon travel pack");
});

test("codes cannot be removed from verification emails", () => {
  const schema = transactionalCopySchema("proposal-verification");
  const base = transactionalDefaults["proposal-verification"];
  assert.equal(schema.safeParse(base).success, true);
  const lost = schema.safeParse({ ...base, heading: "Hello", message: "Open your proposal." });
  assert.equal(lost.success, false);
  assert.match(lost.error.issues[0].message, /Keep \{\{code\}\}/);
  assert.equal(schema.safeParse({ ...base, subject: "Code {{code}}", heading: "Hello", message: "Open it." }).success, false, "subject alone is not enough");
  assert.equal(schema.safeParse({ ...base, ctaLabel: "Open" }).success, false, "fields are fixed per email");
  // A stored copy that is invalid falls back to the default, so a code is always sent.
  assert.deepEqual(effectiveTransactionalCopy("proposal-verification", { heading: "x", message: "y", subject: "z" }), base);
  const email = proposalVerificationTemplate({ ...sample, code: "654321", copy: { subject: "Code", heading: "Hello", message: "Open your proposal." } });
  assert.match(email.text, /654321/);
});

test("saved wording is read per organisation and defaults when absent", async () => {
  const calls = [];
  const db = { query: async (sql, values) => { calls.push(values); return { rows: values[1] === "proposal-client" ? [{ active: { ...transactionalDefaults["proposal-client"], ctaLabel: "View it" } }] : [] }; } };
  assert.equal((await activeTransactionalCopy(db, organisationId, "proposal-client")).ctaLabel, "View it");
  assert.deepEqual(await activeTransactionalCopy(db, organisationId, "travel-pack-client"), transactionalDefaults["travel-pack-client"]);
  assert.deepEqual(calls.map(values => values[0]), [organisationId, organisationId]);
  await assert.rejects(activeTransactionalCopy(db, organisationId, "proposal-staff"), /Unknown editable/);
});

test("staff alerts are listed and previewable but cannot be edited or test-sent", async () => {
  const pool = { query: async () => ({ rows: [] }) };
  const service = new EmailTemplates(pool, organisationId);
  for (const option of transactionalTemplateOptions) {
    const preview = await service.preview(actor, option.slug, option.editable ? transactionalDefaults[option.slug] : null);
    assert.ok(preview.subject && preview.html && preview.text, option.slug);
    assert.doesNotMatch(preview.text, /access=|continue=/, option.slug + " preview has no private link");
  }
  for (const slug of transactionalTemplateOptions.filter(option => !option.editable).map(option => option.slug)) {
    assert.equal((await service.get(actor, slug)).editable, false);
    await assert.rejects(service.change(actor, "request", 0, {}, false, slug), { status: 409 });
    await assert.rejects(service.sendTest(actor, "request", {}, slug), { status: 409 });
  }
  await assert.rejects(service.change(actor, "request", 0, { subject: "x", heading: "Hello", message: "No code" }, false, "travel-pack-verification"), /Keep \{\{code\}\}/);
  assert.match(renderEmailTemplate("questionnaire-acknowledgement", transactionalDefaults["questionnaire-acknowledgement"]).text, /Thank you, we have your trip details\./);
});
