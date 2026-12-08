import test from "node:test";
import assert from "node:assert/strict";
import { createAlertEngine, doesAlertRuleMatch } from "./alert.engine.js";
import { buildAlertDeduplicationKey, shouldCreateRepeatedEvent } from "./alert.deduplication.js";
import { parseAlertRulePayload, parseChannelPayload } from "./alert.validation.js";

const service = { id: 7, category: "API", environment: "production", checkType: "HTTP", critical: true };

test("alert rule validation rejects executable or invalid rule fields", () => {
  assert.throws(() => parseAlertRulePayload({ name: "Unsafe", triggerType: "eval(check)" }), /trigger type/i);
  assert.throws(() => parseAlertRulePayload({ name: "Wrong env", triggerType: "SERVICE_DOWN", environment: "staging" }), /development or production/i);
  assert.deepEqual(parseAlertRulePayload({ name: "API down", triggerType: "SERVICE_DOWN", category: "api", cooldownMinutes: 10 }).category, "API");
});

test("rule matcher supports failure, degradation, latency, uptime, worker, SSL, and dependency triggers", () => {
  assert.equal(doesAlertRuleMatch({ enabled: true, triggerType: "SERVICE_DOWN" }, { service, check: { status: "DOWN" } }), true);
  assert.equal(doesAlertRuleMatch({ enabled: true, triggerType: "SERVICE_DEGRADED" }, { service, check: { status: "DEGRADED" } }), true);
  assert.equal(doesAlertRuleMatch({ enabled: true, triggerType: "CONSECUTIVE_FAILURES", consecutiveFailures: 3 }, { service, check: { status: "DOWN" }, incident: { failureCount: 3 } }), true);
  assert.equal(doesAlertRuleMatch({ enabled: true, triggerType: "LATENCY_THRESHOLD", thresholdValue: 500 }, { service, check: { latencyMs: 501 } }), true);
  assert.equal(doesAlertRuleMatch({ enabled: true, triggerType: "UPTIME_BELOW", thresholdValue: 99 }, { service, check: {}, uptimePercentage: 98.9 }), true);
  assert.equal(doesAlertRuleMatch({ enabled: true, triggerType: "CRITICAL_DEPENDENCY_FAILURE" }, { service, check: {}, dependencyFailed: true }), true);
  assert.equal(doesAlertRuleMatch({ enabled: true, triggerType: "WORKER_STALE" }, { service: { ...service, checkType: "WORKER" }, check: { status: "DOWN" } }), true);
  assert.equal(doesAlertRuleMatch({ enabled: true, triggerType: "SSL_EXPIRY", thresholdValue: 7 }, { service: { ...service, checkType: "SSL" }, check: { details: { daysRemaining: 5 } } }), true);
});

test("persistent deduplication keys and cooldown prevent duplicate delivery", () => {
  const key = buildAlertDeduplicationKey({ ruleId: 1, serviceId: 2, incidentId: 3, eventType: "TRIGGERED", channelId: 4 });
  assert.equal(key, "1:2:3:TRIGGERED:4");
  assert.equal(shouldCreateRepeatedEvent({ latestEvent: { createdAt: "2026-07-31T10:00:00Z" }, now: new Date("2026-07-31T10:05:00Z"), cooldownMinutes: 15 }), false);
  assert.equal(shouldCreateRepeatedEvent({ latestEvent: { createdAt: "2026-07-31T10:00:00Z" }, now: new Date("2026-07-31T10:16:00Z"), cooldownMinutes: 15 }), true);
});

test("channel validation keeps unapproved providers disabled and secrets out of display fields", () => {
  assert.throws(() => parseChannelPayload({ name: "WA", type: "WHATSAPP", config: { accessToken: "secret" } }), /not enabled/i);
  const email = parseChannelPayload({ name: "Ops", type: "EMAIL", config: { recipients: ["ops@example.com"] } });
  assert.equal(email.safeDisplay, "1 email recipient");
  assert.equal(JSON.stringify(email).includes("accessToken"), false);
});


test("SSL alerts require an actual certificate expiry measurement", () => {
  const rule = { enabled: true, triggerType: "SSL_EXPIRY", thresholdValue: 7 };
  const ssl = { ...service, checkType: "SSL" };
  for (const daysRemaining of [null, undefined, "", "5", NaN]) {
    assert.equal(doesAlertRuleMatch(rule, { service: ssl, check: { details: { daysRemaining } } }), false);
  }
  assert.equal(doesAlertRuleMatch(rule, { service: ssl, check: { details: { daysRemaining: 0 } } }), true);
});

test("suppressed and unconfigured events are terminal and are never sent", async () => {
  const events = [];
  const prisma = { alertEvent: { create: async ({ data }) => { const event = { id: events.length + 1, ...data }; events.push(event); return event; } } };
  const engine = createAlertEngine({ prisma, options: {}, incidentService: { addTimeline: async () => { throw new Error("unexpected delivery timeline"); } }, delivery: { deliverEvent: async () => { throw new Error("unexpected delivery"); } } });
  const rule = { id: 3, severity: "WARNING", cooldownMinutes: 15 };
  await engine.createAndDeliver({ rule, service, incident: null, eventType: "SUPPRESSED", summary: "Maintenance", channel: { id: 4 } });
  await engine.createAndDeliver({ rule, service, incident: { id: 6 }, eventType: "RECOVERED", summary: "Recovered", channel: null });
  assert.deepEqual(events.map((event) => event.deliveryStatus), ["SKIPPED", "SKIPPED"]);
});

test("failed delivery does not create a sent timeline record", async () => {
  const timeline = [];
  const prisma = { alertEvent: {
    findFirst: async () => null,
    create: async ({ data }) => ({ id: 1, ...data }),
  } };
  const engine = createAlertEngine({ prisma, options: {}, incidentService: { addTimeline: async (...args) => timeline.push(args) }, delivery: { deliverEvent: async () => ({ deliveryStatus: "FAILED" }) } });
  await engine.createAndDeliver({ rule: { id: 3, severity: "WARNING", cooldownMinutes: 15 }, service, incident: { id: 6 }, eventType: "TRIGGERED", summary: "Service down", channel: { id: 4, type: "EMAIL" } });
  assert.equal(timeline.length, 0);
});


test("matching maintenance rules record suppression once per window and retain each rule event", async () => {
  const rules = [
    { id: 1, organizationId: 4, enabled: true, triggerType: "SERVICE_DOWN", cooldownMinutes: 15, channels: [], severity: "WARNING" },
    { id: 2, organizationId: 4, enabled: true, triggerType: "LATENCY_THRESHOLD", thresholdValue: 500, cooldownMinutes: 15, channels: [], severity: "WARNING" },
  ];
  const events = [];
  let ruleReads = 0;
  let maintenanceReads = 0;
  let checkWrites = 0;
  let timelineWrites = 0;
  const prisma = {
    alertRule: { findMany: async () => { ruleReads += 1; return rules; } },
    healthCheck: { update: async () => { checkWrites += 1; } },
    monitoringIncident: { findFirst: async () => ({ id: 10 }) },
    monitoringNotificationChannel: { findFirst: async () => null },
    alertEvent: { create: async ({ data }) => { events.push(data); return data; } },
  };
  const engine = createAlertEngine({
    prisma,
    options: { enabled: true },
    incidentService: { addTimeline: async () => { timelineWrites += 1; } },
    maintenanceService: { getActiveForService: async () => { maintenanceReads += 1; return { id: 3, organizationId: 4, name: "Maintenance", suppressAlerts: true }; } },
    delivery: { deliverEvent: async () => { throw new Error("Suppressed event must not be delivered"); } },
  });
  await engine.processCheck({ service: { ...service, name: "API" }, check: { id: 20, status: "DOWN", latencyMs: 600 } });
  assert.equal(ruleReads, 1);
  assert.equal(maintenanceReads, 1);
  assert.equal(checkWrites, 1);
  assert.equal(timelineWrites, 1);
  assert.deepEqual(events.map((event) => event.ruleId), [1, 2]);
  assert.ok(events.every((event) => event.deliveryStatus === "SKIPPED"));
});

test("healthy probes still evaluate configured measurement thresholds and require confirmed recovery", async () => {
  const cases = [
    { triggerType: "LATENCY_THRESHOLD", thresholdValue: 100, breached: { check: { latencyMs: 150 } }, missing: {}, clear: { check: { latencyMs: 50 } } },
    { triggerType: "UPTIME_BELOW", thresholdValue: 99, breached: { uptimePercentage: 98 }, missing: {}, clear: { uptimePercentage: 100 } },
    { triggerType: "SSL_EXPIRY", thresholdValue: 60, breached: { check: { details: { daysRemaining: 40 } } }, missing: {}, clear: { check: { details: { daysRemaining: 90 } } } },
  ];
  for (const scenario of cases) {
    const monitored = { ...service, name: "API", checkType: scenario.triggerType === "SSL_EXPIRY" ? "SSL" : "HTTP" };
    const rule = { id: 1, organizationId: 4, enabled: true, name: scenario.triggerType, triggerType: scenario.triggerType, thresholdValue: scenario.thresholdValue, cooldownMinutes: 15, recoveryNotifications: true, severity: "WARNING", channels: [{ channel: { id: 1, enabled: true, type: "EMAIL" } }] };
    let active = null;
    const events = [];
    const prisma = {
      alertRule: { findMany: async () => [rule] },
      monitoringIncident: {
        findMany: async () => active && active.status === "OPEN" ? [active] : [],
        findFirst: async () => active && active.status === "OPEN" ? active : null,
        create: async ({ data }) => (active = { ...data, id: 10, recoveryCount: 0, autoResolve: true }),
        update: async ({ data }) => (active = { ...active, ...data }),
      },
      alertEvent: {
        findMany: async () => events.filter((event) => event.eventType === "TRIGGERED").map(({ ruleId }) => ({ ruleId })),
        findFirst: async () => events.find((event) => event.eventType === "TRIGGERED") || null,
        create: async ({ data }) => { const event = { ...data, id: events.length + 1, createdAt: new Date() }; events.push(event); return event; },
        update: async () => {},
      },
    };
    const engine = createAlertEngine({
      prisma,
      options: { enabled: true, recoveryThreshold: 2 },
      incidentService: { initializeIncident: async (value) => value, addTimeline: async () => {} },
      maintenanceService: { getActiveForService: async () => null },
      delivery: { deliverEvent: async () => ({ deliveryStatus: "SENT" }) },
    });
    const process = (measurements) => engine.processCheck({ ...measurements, service: monitored, check: { status: "HEALTHY", completedAt: new Date().toISOString(), ...measurements.check } });
    await process(scenario.breached);
    assert.equal(active.status, "OPEN", scenario.triggerType);
    assert.deepEqual(events.map((event) => event.eventType), ["TRIGGERED"]);
    await process(scenario.clear);
    assert.equal(active.recoveryCount, 1);
    await process(scenario.missing);
    assert.equal(active.recoveryCount, 0);
    await process(scenario.clear);
    await process(scenario.breached);
    assert.equal(active.recoveryCount, 0);
    assert.equal(active.status, "OPEN");
    await process(scenario.clear);
    assert.equal(active.status, "OPEN");
    await process(scenario.clear);
    assert.equal(active.status, "RESOLVED");
    assert.deepEqual(events.map((event) => event.eventType), ["TRIGGERED", "RECOVERED"]);
  }
});
