import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import http from "node:http";
import test from "node:test";
import { once } from "node:events";
import { createApp } from "../src/app.js";
import { readResendWebhookSecret, ResendDeliveryEvents } from "../src/notifications/resend-webhook.js";

const organisationId = "10000000-0000-4000-8000-000000000001";
const messageId = "10000000-0000-4000-8000-000000000002";
const secret = `whsec_${Buffer.alloc(32, 7).toString("base64")}`;
const event = { type: "email.delivered", created_at: "2026-12-13T12:30:00.000Z", data: { email_id: "provider-message-1" } };

function signed(body, id = "msg_event_1", timestamp = "1797165000") {
  const key = Buffer.from(secret.slice(6), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  return { "content-type": "application/json", "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}` };
}

async function post(server, body, headers) {
  const address = server.address();
  return new Promise((resolve, reject) => {
    const request = http.request({ host: "127.0.0.1", port: address.port, path: "/api/webhooks/resend", method: "POST", headers }, response => {
      response.resume();
      response.on("end", () => resolve(response.statusCode));
    });
    request.on("error", reject);
    request.end(body);
  });
}

test("Resend webhook verifies exact raw bytes, freshness and supported events", async context => {
  const recorded = [];
  const timestamp = "1797165000";
  const app = createApp({ resendWebhook: {
    secret,
    clock: () => Number(timestamp) * 1000,
    delivery: { async record(id, payload) { recorded.push({ id, payload }); return { matched: id !== "msg_unmatched" }; }, async unrecorded() {} },
  } });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const body = JSON.stringify(event);
  assert.equal(await post(server, body, signed(body, "msg_event_1", timestamp)), 204);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].payload.data.email_id, "provider-message-1");
  assert.equal(await post(server, body + " ", signed(body, "msg_event_2", timestamp)), 401);
  assert.equal(await post(server, body, signed(body, "msg_event_3", String(Number(timestamp) - 301))), 401);
  const unsupported = JSON.stringify({ ...event, type: "email.opened" });
  assert.equal(await post(server, unsupported, signed(unsupported, "msg_event_4", timestamp)), 204);
  assert.equal(recorded.length, 1);
  assert.equal(await post(server, body, signed(body, "msg_unmatched", timestamp)), 503);
});

test("an unmatched event is retried for 15 minutes, then acknowledged and kept", async context => {
  const timestamp = "1797165000", now = Number(timestamp) * 1000;
  const noted = [];
  const app = createApp({ resendWebhook: {
    secret, clock: () => now,
    delivery: { async record() { return { matched: false }; }, async unrecorded(id, payload, acknowledged) { noted.push({ id, type: payload.type, acknowledged }); } },
  } });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const at = minutesAgo => JSON.stringify({ ...event, created_at: new Date(now - minutesAgo * 60_000).toISOString() });
  assert.equal(await post(server, at(1), signed(at(1), "msg_fresh", timestamp)), 503, "A new event may still be waiting for the worker");
  assert.equal(await post(server, at(14), signed(at(14), "msg_fourteen", timestamp)), 503);
  assert.equal(await post(server, at(16), signed(at(16), "msg_late", timestamp)), 204, "After the window Resend stops retrying");
  assert.deepEqual(noted, [
    { id: "msg_fresh", type: "email.delivered", acknowledged: false },
    { id: "msg_fourteen", type: "email.delivered", acknowledged: false },
    { id: "msg_late", type: "email.delivered", acknowledged: true },
  ]);
});

test("delivery events are idempotent and older events cannot regress message status", async () => {
  const queries = [];
  let current = { id: messageId, status: "sent", status_updated_at: new Date("2026-12-13T12:00:00Z") };
  let duplicate = false;
  const events = [];
  const client = { async query(sql, values) {
    queries.push({ sql, values });
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
    if (sql.includes("FROM twe.communication_messages")) return { rows: [current] };
    if (sql.includes("INSERT INTO twe.communication_delivery_events")) {
      if (!duplicate) events.push({ event_type: values[4], occurred_at: values[5], details: values[6] });
      return { rowCount: duplicate ? 0 : 1, rows: duplicate ? [] : [{ id: values[0] }] };
    }
    if (sql.includes("SELECT event_type,occurred_at,details")) return { rows: [events.toSorted((a, b) => b.occurred_at - a.occurred_at)[0]] };
    if (sql.includes("UPDATE twe.communication_messages")) { current = { ...current, status: values[2], status_updated_at: values[3] }; return { rowCount: 1, rows: [] }; }
    throw new Error("Unexpected query");
  }, release() {} };
  const delivery = new ResendDeliveryEvents({ async connect() { return client; } }, organisationId, "staging");
  assert.deepEqual(await delivery.record("msg_event_1", event), { matched: true, duplicate: false });
  assert.equal(current.status, "delivered");
  duplicate = true;
  assert.deepEqual(await delivery.record("msg_event_1", event), { matched: true, duplicate: true });
  duplicate = false;
  await delivery.record("msg_event_older", { type: "email.sent", created_at: "2026-12-13T12:10:00.000Z", data: { email_id: "provider-message-1" } });
  assert.equal(current.status, "delivered");
});

test("webhook secret validation fails closed", () => {
  assert.equal(readResendWebhookSecret({}), null);
  assert.equal(readResendWebhookSecret({ TWE_RESEND_WEBHOOK_SECRET: secret }), secret);
  assert.throws(() => readResendWebhookSecret({ TWE_RESEND_WEBHOOK_SECRET: "secret" }), /Invalid Resend webhook configuration/);
});
