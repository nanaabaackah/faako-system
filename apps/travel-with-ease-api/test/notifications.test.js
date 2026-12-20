import test from "node:test";
import assert from "node:assert/strict";
import {
  readNotificationConfig,
  ResendSender,
} from "../src/notifications/resend.js";
import { defaultEnquiryCopy, enquiryTemplate } from "../src/notifications/enquiry-template.js";
import { NotificationOutbox, deliverOne } from "../src/notifications/outbox.js";
import { createContinuationLinks } from "../src/enquiries/continuation-links.js";

const env = {
  APP_ENV: "staging",
  TWE_RESEND_API_KEY: "synthetic-only",
  TWE_EMAIL_FROM: "Travel With Ease <sender@example.invalid>",
  TWE_PORTAL_ORIGIN: "https://portal-staging.example.invalid",
};
test("configuration supports display-name senders and rejects incomplete or unsafe settings", () => {
  assert.equal(readNotificationConfig({}), null);
  assert.equal(readNotificationConfig(env).from, env.TWE_EMAIL_FROM);
  for (const override of [
    { TWE_RESEND_API_KEY: "" },
    { APP_ENV: "stage" },
    { TWE_EMAIL_FROM: "Brand <invalid>" },
    {
      TWE_EMAIL_FROM:
        "Brand\r\nBcc: victim@example.invalid <sender@example.invalid>",
    },
  ])
    assert.throws(() => readNotificationConfig({ ...env, ...override }));
});
test("local/staging redirect only to testing regardless of entered contact or obsolete overrides", async () => {
  for (const environment of ["development", "staging"]) {
    const sent = [];
    const sender = new ResendSender(
      readNotificationConfig({
        ...env,
        APP_ENV: environment,
        TWE_EMAIL_RECIPIENT: "real@example.com",
        TWE_EMAIL_TEST_RECIPIENTS: "real@example.com",
      }),
      async (_url, options) => {
        sent.push(JSON.parse(options.body));
        return { ok: true, json: async () => ({ id: "test" }) };
      },
    );
    const payload = sender.payload({
      name: "Traveller",
      email: "real@example.com",
    });
    await sender.send({ id: "test", delivery_payload: payload });
    assert.deepEqual(sent[0].to, ["testing@travelwitheasegh.com"]);
    assert.equal(sent[0].cc, undefined);
    assert.doesNotMatch(JSON.stringify(sent), /real@example.com/);
    for (const override of [
      { to: ["real@example.com"] },
      { cc: ["real@example.com"] },
      { bcc: ["real@example.com"] },
      { reply_to: "real@example.com" },
      { html: undefined },
    ])
      await assert.rejects(
        sender.send({
          id: "test",
          delivery_payload: { ...payload, ...override },
        }),
      );
    assert.equal(sent.length, 1);
  }
});
test("production sends separately pinned customer and staff messages with stable retries", async () => {
  const sent = [];
  const sender = new ResendSender(
    readNotificationConfig({ ...env, APP_ENV: "production" }),
    async (url, options) => {
      sent.push({ url, options });
      return { ok: true, json: async () => ({ id: "synthetic-message" }) };
    },
  );
  assert.throws(() => sender.payload({ email: "invalid" }));
  const enquiryId = "57f9be65-c7aa-4bf8-97ce-e60fdb8e3c33";
  const payload = sender.payload({
    id: enquiryId,
    contact: { name: "Traveller", email: "customer@example.invalid" },
    notes: "private itinerary",
  });
  assert.deepEqual(payload.to, ["customer@example.invalid"]);
  assert.equal(payload.cc, undefined);
  assert.deepEqual(payload.staff.to, ["notifications@travelwitheasegh.com"]);
  assert.doesNotMatch(payload.staff.html + payload.staff.text, /private itinerary|customer@example|continue=v1/);
  assert.match(payload.staff.html, /View enquiry/);
  assert.match(payload.staff.html, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
  assert.match(payload.staff.html, /width:208px;max-width:100%;height:auto;border:0;color:#d8b56a/);
  assert.match(payload.staff.html, /portal-staging\.example\.invalid/);
  const job = { id: "synthetic-job", enquiry_id: enquiryId, delivery_payload: payload };
  await sender.send(job);
  await sender.send(job);
  assert.equal(sent.length, 4);
  for (let i = 0; i < 2; i++) {
    assert.equal(sent[i].options.headers["Idempotency-Key"], sent[i + 2].options.headers["Idempotency-Key"]);
    assert.equal(sent[i].options.body, sent[i + 2].options.body);
    assert.equal(sent[i].url, "https://api.resend.com/emails");
    assert.equal(sent[i].options.redirect, "error");
    assert.equal(JSON.parse(sent[i].options.body).staff, undefined);
  }
  assert.notEqual(sent[0].options.headers["Idempotency-Key"], sent[1].options.headers["Idempotency-Key"]);
  for (const changed of [{ ...payload, cc: [] }, { ...payload, staff: { ...payload.staff, to: ["attacker@example.invalid"] } }, { ...payload, staff: { ...payload.staff, text: "private link" } }]) {
    await assert.rejects(sender.send({ ...job, delivery_payload: changed }));
  }
  assert.equal(sent.length, 4);
});

test("existing pinned staff markup remains byte-stable while arbitrary HTML is rejected", async () => {
  const sent = [];
  const config = readNotificationConfig(env);
  const sender = new ResendSender(config, async (_url, options) => {
    sent.push({ body: options.body, key: options.headers["Idempotency-Key"] });
    return { ok: true, json: async () => ({ id: "synthetic-message" }) };
  });
  const enquiryId = "57f9be65-c7aa-4bf8-97ce-e60fdb8e3c33";
  const payload = sender.payload({ id: enquiryId, contact: { name: "Traveller", email: "customer@example.invalid" } });
  // Literal markup from the previous deployed staff renderer.
  const reference = "57F9BE65";
  const enquiryUrl = new URL("/?section=enquiries&enquiryId=" + enquiryId, config.portalOrigin).href;
  const legacyHtml = '<!doctype html><html lang="en"><body style="margin:0;background:#f4ede3;color:#010c33;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fff"><tr><td style="padding:24px;background:#010c33"><img src="' + config.publicOrigin + '/brand/Primary%20gold.png" width="208" alt="Travel With Ease" style="display:block;max-width:100%;height:auto;border:0"></td></tr><tr><td style="padding:32px 24px;border-top:4px solid #d8b56a"><h1 style="margin:0 0 18px;font-size:24px">New enquiry</h1><p style="font-size:16px;line-height:1.65">A new enquiry has been received. Reference: <strong>' + reference + '</strong>.</p><p style="margin:28px 0 0"><a href="' + enquiryUrl + '" style="display:inline-block;padding:14px 20px;background:#010c33;color:#fff;text-decoration:none;font-weight:bold">View enquiry</a></p><p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#656874">Sign in with your approved staff identity. This link does not bypass workspace access controls.</p></td></tr></table></td></tr></table></body></html>';
  const job = { id: "legacy-staff-visual", enquiry_id: enquiryId, delivery_payload: { ...payload, staff: { ...payload.staff, html: legacyHtml } } };
  await sender.send(job);
  await sender.send(job);
  assert.equal(JSON.parse(sent[1].body).html, legacyHtml);
  assert.deepEqual(sent[1], sent[3]);
  await assert.rejects(sender.send({ ...job, delivery_payload: { ...job.delivery_payload, staff: { ...job.delivery_payload.staff, html: legacyHtml + "<p>tampered</p>" } } }), /delivery_configuration_changed/);
  assert.equal(sent.length, 4);
});

test("partial provider failure retries the same two requests without changing their idempotency keys", async () => {
  const calls = [];
  const accepted = new Map();
  const sender = new ResendSender(readNotificationConfig({ ...env, APP_ENV: "production" }), async (_url, options) => {
    const key = options.headers["Idempotency-Key"];
    calls.push({ key, body: options.body });
    if (key.endsWith("-staff") && calls.length === 2) return { ok: false };
    if (!accepted.has(key)) accepted.set(key, "provider-" + accepted.size);
    return { ok: true, json: async () => ({ id: accepted.get(key) }) };
  });
  const enquiryId = "57f9be65-c7aa-4bf8-97ce-e60fdb8e3c33";
  const job = { id: "retry-job", enquiry_id: enquiryId, delivery_payload: sender.payload({ id: enquiryId, contact: { email: "customer@example.invalid" } }) };
  await assert.rejects(sender.send(job), /provider_rejected/);
  assert.deepEqual(await sender.send(job), { customer: "provider-0", staff: "provider-1" });
  assert.equal(accepted.size, 2);
  assert.deepEqual(calls.slice(0, 2), calls.slice(2));
});

test("staging pair never sends to a real customer or staff mailbox", async () => {
  const messages = [];
  const sender = new ResendSender(readNotificationConfig(env), async (_url, options) => {
    messages.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ id: "synthetic" }) };
  });
  const enquiryId = "57f9be65-c7aa-4bf8-97ce-e60fdb8e3c33";
  await sender.send({ id: "staging-job", enquiry_id: enquiryId, delivery_payload: sender.payload({ id: enquiryId, contact: { email: "real@example.invalid" } }) });
  assert.equal(messages.length, 2);
  assert.ok(messages.every(message => message.to[0] === "testing@travelwitheasegh.com" && !message.cc));
  assert.doesNotMatch(JSON.stringify(messages), /real@example.invalid|notifications@travelwitheasegh.com/);
});
test("acknowledgement creates a private expiring questionnaire fragment without enquiry answers", () => {
  const sender = new ResendSender(
    readNotificationConfig({ ...env, APP_ENV: "production" }),
    null,
    { ...defaultEnquiryCopy, message: "Received.", ctaLabel: "Old label" },
    createContinuationLinks({
      secret: "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG",
      origin: "https://travelwitheasegh.com",
      clock: () => Date.parse("2026-11-13T10:00:00.000Z"),
    }),
  );
  const payload = sender.payload({
    id: "57f9be65-c7aa-4bf8-97ce-e60fdb8e3c33",
    createdAt: "2026-11-13T10:00:00.000Z",
    contact: { name: "Traveller", email: "traveller@example.invalid" },
    answers: { passport: "must-not-appear" },
  });
  assert.doesNotMatch(payload.staff.html + payload.staff.text, /continue=v1|traveller@example.invalid|passport/);
  for (const output of [payload.html, payload.text]) {
    assert.match(output, /Complete your trip details/);
    assert.match(output, /plan-your-trip#continue=v1\./);
    assert.match(output, /Valid for 14 days/);
    assert.doesNotMatch(output, /must-not-appear|passport/);
  }
});
test("template includes public company identity, escaped greeting and plaintext", () => {
  const template = enquiryTemplate({ name: '<img src=x onerror="alert(1)">' });
  assert.match(template.html, /&lt;img/);
  assert.doesNotMatch(template.html, /<img src=x/);
  for (const output of [template.html, template.text]) {
    for (const value of [
      "Travel With Ease",
      "info@travelwitheasegh.com",
      "233208387020",
      "travelwitheaseghana",
      "sent automatically",
    ])
      assert.ok(output.includes(value));
    assert.doesNotMatch(output, /nana.oseiwusu@gmail.com|IATA|tracking.pixel/);
    assert.doesNotMatch(output, /business registration|BN\d{6,}|House no\s+\d|TWE\s+Concierge/i);
  }
  assert.match(template.html, /Primary%20gold.png/);
  assert.match(
    enquiryTemplate({ test: true }).html,
    /No enquiry, booking or payment was created/,
  );
});

test("acknowledgements include only available submitted trip details and a short reference", () => {
  const template = enquiryTemplate({
    name: "Ama Mensah",
    context: {
      reference: "57f9be65-c7aa-4bf8-97ce-e60fdb8e3c33",
      serviceTitle: "Full Trip Planning",
      details: {
        destination: "Lisbon",
        enquiryType: "celebration",
        travelTimeframe: "2027-02-12 to 2027-02-19",
        travellers: 4,
      },
    },
  });
  for (const output of [template.html, template.text]) {
    for (const value of ["Ama Mensah", "Lisbon", "celebration", "12 Feb 2027–19 Feb 2027", "4", "Full Trip Planning", "57F9BE65"]) assert.match(output, new RegExp(value));
    assert.doesNotMatch(output, /Package:/);
    assert.match(output, /not a booking or payment confirmation/i);
  }
});

test("questionnaire acknowledgement omits missing fields and does not issue another continuation or staff email", () => {
  const sender = new ResendSender(
    readNotificationConfig({ ...env, APP_ENV: "production" }),
    null,
    defaultEnquiryCopy,
    { issue: () => { throw new Error("completion must not issue a continuation"); } },
  );
  const payload = sender.payload({
    id: "57f9be65-c7aa-4bf8-97ce-e60fdb8e3c33",
    notificationEvent: "questionnaire_submitted",
    contact: { name: "Ama Mensah", email: "customer@example.invalid" },
    details: { answers: { "541981576": "Lisbon", "836507955": "2" } },
  }, { context: {} });
  assert.match(payload.html, /We’ve received your trip details/);
  assert.match(payload.text, /Destination: Lisbon/);
  assert.match(payload.text, /Travellers: 2/);
  assert.doesNotMatch(payload.text, /Trip type:|Proposed travel dates:|Package:|Service:|Complete your trip details/);
  assert.equal(payload.staff, undefined);
});
test("failure preserves durable retry policy without logging provider details", async () => {
  const job = { id: "synthetic" };
  const actions = [];
  const outbox = {
    claim: async (factory) => {
      assert.equal(typeof factory, "function");
      return job;
    },
    finish: async () => {
      actions.push("finish");
      return true;
    },
    fail: async () => actions.push("fail"),
  };
  const sender = {
    payload: () => ({}),
    send: async () => {
      throw new Error("secret provider body");
    },
  };
  const logs = [];
  assert.equal(
    await deliverOne(outbox, sender, { warn: (...args) => logs.push(args) }),
    true,
  );
  assert.deepEqual(actions, ["fail"]);
  assert.doesNotMatch(JSON.stringify(logs), /secret provider body/);
  sender.send = async () => "synthetic-provider-id";
  await deliverOne(outbox, sender);
  assert.deepEqual(actions, ["fail", "finish"]);
});

test("finishing an enquiry delivery records both provider messages atomically", async () => {
  const queries = [];
  const client = {
    async query(sql, values) {
      queries.push({ sql, values });
      if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return { rows: [] };
      if (sql.includes("UPDATE twe.notification_outbox")) return { rowCount: 1, rows: [] };
      if (sql.includes("INSERT INTO twe.communication_messages")) return { rowCount: 1, rows: [] };
      throw new Error("Unexpected query");
    },
    release() {},
  };
  const outbox = new NotificationOutbox(
    { async connect() { return client; } },
    "10000000-0000-4000-8000-000000000001",
    "staging",
  );
  const job = {
    id: "10000000-0000-4000-8000-000000000002",
    enquiry_id: "10000000-0000-4000-8000-000000000003",
    lease_token: "10000000-0000-4000-8000-000000000004",
    delivery_payload: {
      to: ["testing@travelwitheasegh.com"], subject: "Your enquiry",
      staff: { to: ["testing@travelwitheasegh.com"], subject: "New enquiry" },
    },
  };
  assert.equal(await outbox.finish(job, { customer: "resend-customer", staff: "resend-staff" }), true);
  const inserts = queries.filter(({ sql }) => sql.includes("INSERT INTO twe.communication_messages"));
  assert.equal(inserts.length, 2);
  assert.deepEqual(inserts.map(({ values }) => values.slice(2)), [
    ["staging", job.enquiry_id, "testing@travelwitheasegh.com", "enquiry-acknowledgement", "Your enquiry", "resend-customer"],
    ["staging", job.enquiry_id, "testing@travelwitheasegh.com", "enquiry-staff-notification", "New enquiry", "resend-staff"],
  ]);
  assert.equal(queries.at(-1).sql, "COMMIT");
});

test("final Resend transport fails closed on unsafe recipients and extra recipient fields", async () => {
  const sent = [];
  const config = readNotificationConfig(env);
  const sender = new ResendSender(config, async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ id: "synthetic-message" }) };
  });
  const payload = { from: config.from, to: ["testing@travelwitheasegh.com"], subject: "[STAGING] Review", text: "Review requested", html: "<p>Review requested</p>" };
  for (const changed of [{ ...payload, to: ["staff@example.invalid"] }, { ...payload, to: [...payload.to, "staff@example.invalid"] }, { ...payload, cc: ["staff@example.invalid"] }, { ...payload, bcc: ["staff@example.invalid"] }, { ...payload, from: "other@example.invalid" }])
    await assert.rejects(sender.sendMessage(changed, "review-test"), /delivery_configuration_changed/);
  const invalid = new ResendSender({ ...config, environment: "unknown" }, () => { throw new Error("Transport must not run"); });
  await assert.rejects(invalid.sendMessage(payload, "review-test"), /delivery_configuration_changed/);
  assert.equal(sent.length, 0);
  await sender.sendMessage(payload, "review-test");
  assert.deepEqual(sent, [payload]);
});
