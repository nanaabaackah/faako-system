import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {
  EmailTemplates,
  emailTemplateRoutes,
  templateCopySchema,
} from "../src/notifications/templates.js";
import {
  defaultEnquiryCopy,
  enquiryTemplate,
  defaultInvitationCopy,
  invitationTemplate,
} from "../src/notifications/enquiry-template.js";
import { hasPermission } from "../src/auth/permissions.js";
import { ResendSender } from "../src/notifications/resend.js";
import { renderEmailTemplate } from "../src/notifications/template-catalogue.js";

test("staff invitation uses branded, escaped copy and a fixed workspace link without issuing access", () => {
  const invitation = invitationTemplate({
    copy: { ...defaultInvitationCopy, heading: "<script>unsafe</script>" },
  });
  assert.match(invitation.html, /&lt;script&gt;unsafe/);
  assert.match(
    invitation.html,
    /href="https:\/\/portal.travelwitheasegh.com\/"/,
  );
  assert.match(invitation.text, /does not grant workspace access/);
  assert.match(invitation.text, /activation code separately/);
  assert.doesNotMatch(
    invitation.html,
    /<script>|business registration|BN\d{6,}|TWE\s+Concierge|House no\s+\d/i,
  );
  assert.throws(() => renderEmailTemplate("unknown", defaultInvitationCopy));
});

test("template type is allowlisted before any database query and defaults remain compatible", async () => {
  const calls = [];
  const service = new EmailTemplates(
    {
      async query(sql, values) {
        calls.push({ sql, values });
        return { rows: [] };
      },
    },
    "tenant-a",
  );
  const actor = { id: "staff", role: "owner", organisationId: "tenant-a" };
  assert.deepEqual((await service.get(actor)).draft, defaultEnquiryCopy);
  assert.deepEqual(
    (await service.get(actor, "staff-invitation")).draft,
    defaultInvitationCopy,
  );
  assert.deepEqual(
    await service.activeCopy("staff-invitation"),
    defaultInvitationCopy,
  );
  assert.deepEqual(
    calls.map((call) => call.values),
    [
      ["tenant-a", "enquiry-acknowledgement"],
      ["tenant-a", "staff-invitation"],
      ["tenant-a", "staff-invitation"],
    ],
  );
  await assert.rejects(service.get(actor, "other-tenant-template"));
  await assert.rejects(
    service.change(actor, "test", 0, defaultEnquiryCopy, false, "unknown"),
  );
  assert.equal(calls.length, 3);
});

test("template copy is bounded and escaped; delivery and mandatory footer are code-owned", () => {
  for (const copy of [
    {
      ...defaultEnquiryCopy,
      subject: "Injected\r\nBcc: other@example.invalid",
    },
    { ...defaultEnquiryCopy, to: "attacker@example.invalid" },
    { ...defaultEnquiryCopy, message: "x".repeat(3001) },
  ])
    assert.equal(templateCopySchema.safeParse(copy).success, false);
  const copy = {
    ...defaultEnquiryCopy,
    heading: "<script>alert(1)</script>",
    message: "<img src=x onerror=alert(1)>",
  };
  const rendered = enquiryTemplate({ copy });
  assert.match(rendered.html, /&lt;script&gt;/);
  assert.doesNotMatch(rendered.html, /<script>|<img src=x/);
  assert.match(rendered.html, /isn’t a booking or payment confirmation/);
  const staging = new ResendSender(
    { environment: "staging", from: "test@example.invalid" },
    null,
    copy,
  ).payload({ email: "real@example.invalid" });
  assert.deepEqual(staging.to, ["testing@travelwitheasegh.com"]);
  assert.equal(staging.cc, undefined);
  assert.match(staging.html, /&lt;script&gt;/);
});

test("template service refuses cross-tenant actors and privileged editor actions before querying", async () => {
  const service = new EmailTemplates(
    {
      query() {
        throw new Error("must not query");
      },
    },
    "tenant-a",
  );
  for (const actor of [
    { id: "staff", role: "platform_admin", organisationId: "tenant-b" },
    { id: "staff", role: "owner", organisationId: "tenant-b" },
  ]) {
    await assert.rejects(service.get(actor), { status: 403 });
    await assert.rejects(service.change(actor, "test", 0, defaultEnquiryCopy), {
      status: 403,
    });
  }
  const editor = { id: "staff", role: "editor", organisationId: "tenant-a" };
  assert.doesNotThrow(() => service.check(editor, "enquiry-acknowledgement"));
  await assert.rejects(service.get(editor, "staff-invitation"), { status: 403 });
  await assert.rejects(service.change(editor, "test", 0, null, true), { status: 403 });
  await assert.rejects(service.sendTest(editor, "test", defaultInvitationCopy, "staff-invitation"), { status: 403 });
});

test("template HTTP preview requires appropriate permission, CSRF and strict input; never sends email", async (context) => {
  let role = "owner",
    saves = 0;
  const actor = () => ({ id: "staff", role, organisationId: "tenant-a" });
  const service = new EmailTemplates({}, "tenant-a");
  service.get = async (actor, slug) => { service.check(actor, slug); return { version: 0, draft: defaultEnquiryCopy }; };
  service.change = async (actor, requestId, version, copy, activate, slug) => {
    service.check(actor, slug, activate);
    saves++;
    return { version: 1 };
  };
  const auth = {
    requirePermission: (permission) => (req, res, next) => {
      req.staff = actor();
      return hasPermission(req.staff, permission, "tenant-a")
        ? next()
        : res.sendStatus(403);
    },
    requireMutation: (req, res, next) =>
      req.get("X-CSRF-Token") === "synthetic" ? next() : res.sendStatus(403),
  };
  const app = express();
  app.use(express.json());
  app.use(emailTemplateRoutes(service, auth));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, csrf = true) =>
    fetch(origin + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(csrf ? { "X-CSRF-Token": "synthetic" } : {}),
      },
      body: JSON.stringify(body),
    });
  assert.equal((await post("/preview", defaultEnquiryCopy, false)).status, 403);
  assert.equal(
    (await post("/preview", { ...defaultEnquiryCopy, html: "unsafe" })).status,
    400,
  );
  const preview = await post("/preview", defaultEnquiryCopy);
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).data.preview, true);
  assert.equal(saves, 0);
  const invitation = await post(
    "/staff-invitation/preview",
    defaultInvitationCopy,
  );
  assert.equal(invitation.status, 200);
  assert.match(
    (await invitation.json()).data.html,
    /This email alone does not grant workspace access/,
  );
  assert.equal(
    (await post("/staff-invitation/preview", defaultInvitationCopy, false))
      .status,
    403,
  );
  assert.equal(
    (await post("/unknown/preview", defaultInvitationCopy)).status,
    400,
  );
  assert.equal(saves, 0);
  role = "platform_admin";
  assert.equal((await post("/staff-invitation/preview", defaultInvitationCopy)).status, 200);
  for (const denied of ["editor"]) {
    role = denied;
    assert.equal((await fetch(origin)).status, 200);
    assert.equal((await post("/preview", defaultEnquiryCopy)).status, 200);
    assert.equal((await post("/activate", { expectedVersion: 1 })).status, 403);
    assert.equal((await fetch(origin + "/staff-invitation")).status, 403);
    assert.equal((await post("/staff-invitation/draft", { expectedVersion: 0, copy: defaultInvitationCopy })).status, 403);
    assert.equal(
      (await post("/staff-invitation/preview", defaultInvitationCopy)).status,
      403,
    );
    assert.equal(
      (await post("/draft", { expectedVersion: 0, copy: defaultEnquiryCopy }))
        .status,
      200,
    );
  }
});

test("email formatting is semantic, safe and equivalent in the plain-text alternative", () => {
  const copy = { ...defaultEnquiryCopy, message: "**Thank you** for choosing us.\n\n*Next steps*\n- Review <script>unsafe</script>\n- Reply when ready\n\n1. First\n2. Second" };
  const rendered = enquiryTemplate({ copy, continuation: true, ctaUrl: "https://travelwitheasegh.com/plan-your-trip#continue=sample" });
  assert.match(rendered.html, /<strong>Thank you<\/strong>/);
  assert.match(rendered.html, /<em>Next steps<\/em>/);
  assert.match(rendered.html, /<ul[^>]*><li>Review &lt;script&gt;unsafe&lt;\/script&gt;<\/li><li>Reply when ready<\/li><\/ul>/);
  assert.match(rendered.html, /<ol start="1"[^>]*><li>First<\/li><li>Second<\/li><\/ol>/);
  assert.doesNotMatch(rendered.html, /<script>/);
  assert.match(rendered.text, /Thank you for choosing us\./);
  assert.match(rendered.text, /1\. First\n2\. Second/);
  assert.doesNotMatch(rendered.text, /\*\*Thank you\*\*/);
  assert.match(rendered.text, /This link is open for 14 days/);
  assert.match(rendered.text, /isn’t a booking or payment confirmation/);
  assert.match(rendered.html, /Complete your trip details/);
});

test("email revision history and restore use the same tenant and template scope", async () => {
  const calls = [];
  const actor = { id: "staff", role: "owner", organisationId: "tenant-a" };
  const service = new EmailTemplates({ async query(sql, values) {
    calls.push({ sql, values });
    return { rows: values.length === 3 && values[2] !== 7 ? [] : [{ version: 7, kind: "draft", copy: defaultInvitationCopy }] };
  } }, "tenant-a");
  assert.equal((await service.history(actor, "staff-invitation"))[0].version, 7);
  service.change = async (...args) => args;
  assert.deepEqual(await service.restore(actor, "request", 9, 7, "staff-invitation"),
    [actor, "request", 9, defaultInvitationCopy, false, "staff-invitation", 7]);
  await assert.rejects(service.restore(actor, "request", 9, 8, "staff-invitation"), { status: 404 });
  await assert.rejects(service.history({ ...actor, organisationId: "tenant-b" }), { status: 403 });
  assert.deepEqual(calls.map(call => call.values), [
    ["tenant-a", "staff-invitation"], ["tenant-a", "staff-invitation", 7], ["tenant-a", "staff-invitation", 8],
  ]);
});

test("template test sends sample data to the fixed test mailbox in both hosted environments", async () => {
  for (const environment of ["staging", "production"]) {
    let message, key;
    const sender = new ResendSender({ environment, from: "sender@example.invalid" });
    sender.sendMessage = async (payload, attemptKey) => { message = payload; key = attemptKey; return "synthetic-id"; };
    const attempt = "12345678-1234-4234-8234-123456789abc";
    await sender.sendTemplateTest("staff-invitation", defaultInvitationCopy, attempt);
    assert.deepEqual(message.to, ["testing@travelwitheasegh.com"]);
    assert.match(message.subject, /^\[TEST\]/);
    assert.match(message.text, /sample data only/);
    assert.match(message.text, /does not grant workspace access/);
    assert.equal(message.cc, undefined);
    assert.equal(key, `twe-template-test-${environment}-${attempt}`);
  }
  const unavailable = new ResendSender({ environment: "test", from: "sender@example.invalid" });
  await assert.rejects(unavailable.sendTemplateTest("enquiry-acknowledgement", defaultEnquiryCopy, "12345678-1234-4234-8234-123456789abc"), /test_delivery_unavailable/);
});
