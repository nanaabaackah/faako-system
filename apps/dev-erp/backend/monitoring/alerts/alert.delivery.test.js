import test from "node:test";
import assert from "node:assert/strict";
import { createAlertDelivery } from "./alert.delivery.js";

const incident = { id: 9, organizationId: 2, severity: "CRITICAL", status: "OPEN", title: "API down", summary: "Safe summary", service: { name: "API", environment: "production" } };
const event = { id: 4, eventType: "TRIGGERED", safeSummary: "API unavailable", attemptCount: 0, deliveryStatus: "PENDING", nextAttemptAt: null };

const makeDb = (initial = event) => {
  let row = { ...initial };
  const notifications = [];
  const prisma = {
    monitoringNotification: { create: async ({ data }) => { notifications.push(data); } },
    alertEvent: {
      findUnique: async () => ({ ...row }),
      updateMany: async ({ where, data }) => {
        if (where.id !== row.id || where.deliveryStatus !== row.deliveryStatus || where.attemptCount !== row.attemptCount) return { count: 0 };
        if (where.OR && row.nextAttemptAt && row.nextAttemptAt > where.OR[1].nextAttemptAt.lte) return { count: 0 };
        const count = data.attemptCount?.increment ? row.attemptCount + data.attemptCount.increment : row.attemptCount;
        row = { ...row, ...data, attemptCount: count };
        return { count: 1 };
      },
    },
    $transaction: async (callback) => {
      const snapshot = { ...row }; const length = notifications.length;
      try { return await callback(prisma); } catch (error) { row = snapshot; notifications.length = length; throw error; }
    },
  };
  return { prisma, notifications, read: () => ({ ...row }) };
};
const channel = { id: 2, type: "EMAIL", enabled: true, encryptedConfig: "encrypted" };
const channelCrypto = { decrypt: () => JSON.stringify({ recipients: ["ops@example.com"] }) };
const options = { maxRetries: 3, retryDelayMs: 1000, appBaseUrl: "https://dev.example.com" };

test("in-app recovery delivery persists one linked notification and marks the event sent", async () => {
  const recovery = { ...event, eventType: "RECOVERED" };
  const { prisma, notifications, read } = makeDb(recovery);
  const delivery = createAlertDelivery({ prisma, options });
  const inApp = { id: 1, type: "IN_APP", enabled: true };
  await delivery.deliverEvent(recovery, inApp, { ...incident, status: "RESOLVED" });
  await delivery.deliverEvent(recovery, inApp, incident);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].link, "/system-health?incident=9");
  assert.equal(notifications[0].title, "Service recovered: API");
  assert.equal(read().deliveryStatus, "SENT");
});

test("concurrent email delivery claims result in only one provider request", async () => {
  const { prisma, read } = makeDb();
  let sent = 0;
  let message;
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const delivery = createAlertDelivery({ prisma, options, channelCrypto, sendEmail: async (payload) => { sent += 1; message = payload; await pending; } });
  const first = delivery.deliverEvent(event, channel, incident);
  await Promise.resolve();
  await delivery.deliverEvent(event, channel, incident);
  release();
  await first;
  assert.equal(sent, 1);
  assert.equal(read().deliveryStatus, "SENT");
  assert.equal(message.idempotencyKey, "dev-erp-monitoring/production/4");
  assert.match(message.html, /Open incident in Dev ERP/);
});

test("email failures retain sanitized delivery state without leaking provider secrets", async () => {
  const { prisma, read } = makeDb();
  const delivery = createAlertDelivery({ prisma, channelCrypto, sendEmail: async () => { throw new Error("token=super-secret provider unavailable"); }, options: { ...options, maxRetries: 1 } });
  await delivery.deliverEvent(event, channel, incident);
  assert.equal(read().deliveryStatus, "FAILED");
  assert.equal(read().errorSummary.includes("super-secret"), false);
});

test("test emails are branded and do not create or modify incident records", async () => {
  let message;
  const delivery = createAlertDelivery({ prisma: {}, channelCrypto, options, sendEmail: async (payload) => { message = payload; } });
  assert.equal((await delivery.testChannel(channel)).status, "SENT");
  assert.match(message.subject, /^\[TEST\]/);
  assert.match(message.html, /No incident has occurred/);
  assert.doesNotMatch(message.html, /system-health\?incident=/);
  assert.equal(message.idempotencyKey, undefined);
  assert.equal((await delivery.testChannel({ type: "IN_APP", enabled: true })).status, "SKIPPED");
});
