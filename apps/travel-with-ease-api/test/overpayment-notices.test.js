import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OverpaymentNoticeOutbox, OverpaymentNotices, formatMoney } from "../src/travel-plans/overpayment-notices.js";
import { overpaymentNoticeTemplate } from "../src/notifications/enquiry-template.js";
import { renderEmailTemplate } from "../src/notifications/template-catalogue.js";
import { transactionalCopySchema, transactionalDefaults, transactionalOption } from "../src/notifications/transactional-templates.js";
import { isAllowedPortalApiRoute } from "../src/portal/proxy.js";

const amounts = { paid: "GH₵2,500.00", credit: "GH₵500.00", fee: "GH₵2,000.00" };

test("the credit email uses the owner-approved wording, with no emoji and no button", () => {
  assert.deepEqual(transactionalDefaults["overpayment-client"], {
    subject: "Your planning fee for your {{trip}}",
    heading: "We received more than your planning fee",
    message: "Thank you for your payment for your {{trip}}. We received {{paid}}, which is {{credit}} more than your planning fee of {{fee}}. You can choose what happens to the difference: we can refund it to you, or keep it as credit towards your trip planning. Just reply to this email to tell us which you prefer. We won’t use the credit without your agreement.",
  });
  const email = overpaymentNoticeTemplate({ name: "Ama Mensah", destination: "Cape Coast", startDate: "2028-06-01", endDate: "2028-06-05", ...amounts });
  assert.equal(email.subject, "Your planning fee for your Cape Coast trip");
  assert.match(email.text, /Hello Ama,/);
  assert.match(email.text, /We received GH₵2,500\.00, which is GH₵500\.00 more than your planning fee of GH₵2,000\.00\./);
  assert.match(email.text, /reply to this email and we’ll check it with you/);
  assert.doesNotMatch(email.html, /<a href="[^"]*" style="display:inline-block;padding:14px 20px/, "no call-to-action button");
  assert.doesNotMatch(email.text + email.html, /\p{Extended_Pictographic}/u);
  assert.match(overpaymentNoticeTemplate({ staging: true, ...amounts }).subject, /^\[STAGING\] /);
  assert.match(renderEmailTemplate("overpayment-client", transactionalDefaults["overpayment-client"]).text, /GH₵500\.00 more/);
});

test("staff can edit the wording but never remove the credit amount", () => {
  const option = transactionalOption("overpayment-client");
  assert.deepEqual([option.group, option.editable, option.required], ["packs", true, ["credit"]]);
  const schema = transactionalCopySchema("overpayment-client");
  assert.equal(schema.safeParse({ ...transactionalDefaults["overpayment-client"], message: "Thanks. You have {{credit}} in credit." }).success, true);
  assert.equal(schema.safeParse({ ...transactionalDefaults["overpayment-client"], message: "Thanks for paying." }).success, false);
  assert.equal(schema.safeParse({ ...transactionalDefaults["overpayment-client"], ctaLabel: "Open" }).success, false, "no button field");
});

test("amounts are formatted as staff see them in the payments panel", () => {
  assert.equal(formatMoney(250000, "GHS"), "GH₵2,500.00");
  assert.equal(formatMoney(2500, "USD"), "US$25.00");
  assert.equal(formatMoney(1500, "JPY"), "JP¥1,500");
});

test("only Owners and Superadmins send; the portal allows only the two route shapes", async () => {
  const service = new OverpaymentNotices({}, "tenant", "test");
  for (const actor of [{ id: "a", role: "editor", organisationId: "tenant" }, { id: "a", role: "owner", organisationId: "other" }]) {
    await assert.rejects(service.send("TP-ABCDEF123456", "10000000-0000-4000-8000-000000000001", actor, "test"), { status: 403 });
  }
  for (const method of ["GET", "POST"]) assert.equal(isAllowedPortalApiRoute(method, "/api/agent/travel-plans/TP-ABCDEF123456/overpayment-notices"), true);
  assert.equal(isAllowedPortalApiRoute("DELETE", "/api/agent/travel-plans/TP-ABCDEF123456/overpayment-notices"), false);
});

test("outside production the email only ever goes to the test mailbox", () => {
  const job = { currency: "GHS", paid_minor: "250000", credit_minor: "50000", fee_minor: "200000" };
  const plan = { client_email: "client@example.invalid", client_name: "Ama Mensah", destination: "Cape Coast" };
  const copy = transactionalDefaults["overpayment-client"];
  const staging = new OverpaymentNoticeOutbox({}, "tenant", { environment: "staging", from: "TWE <hello@example.invalid>" }).payload(job, plan, copy);
  assert.deepEqual(staging.to, ["testing@travelwitheasegh.com"]);
  assert.match(staging.subject, /^\[STAGING\] /);
  assert.deepEqual(new OverpaymentNoticeOutbox({}, "tenant", { environment: "production", from: "x" }).payload(job, plan, copy).to, ["client@example.invalid"]);
});

test("the send is rate limited, CSRF-protected, never automatic and logs no amounts", () => {
  const routes = readFileSync(new URL("../src/travel-plans/routes.js", import.meta.url), "utf8");
  assert.match(routes, /router\.post\("\/:reference\/overpayment-notices",auth\.requireMutation,auth\.requirePermission\("plans\.approve"\),\s*limiter\(\{ limit: 20, windowMs: 10 \* 60_000/);
  const source = readFileSync(new URL("../src/travel-plans/overpayment-notices.js", import.meta.url), "utf8");
  assert.deepEqual([...source.matchAll(/logger\?\.\w+\((\{[^}]*\})/g)].map(match => match[1]), ['{ eventName: "overpayment_notice.delivery_failed", jobId: job.id }']);
  // Only staff pressing send creates a notice: nothing else in the API inserts one.
  for (const file of ["payments.js", "payment-rules.js", "repository.js", "pack-delivery.js"]) {
    assert.doesNotMatch(readFileSync(new URL("../src/travel-plans/" + file, import.meta.url), "utf8"), /overpayment_notices|OverpaymentNotices/, file);
  }
  const migration = readFileSync(new URL("../db/migrations/050_overpayment_notices.sql", import.meta.url), "utf8");
  assert.doesNotMatch(migration, /\bDROP (TABLE|COLUMN|TRIGGER|FUNCTION|INDEX)\b/i, "additive only");
  assert.match(migration, /'overpayment-client'/);
});
