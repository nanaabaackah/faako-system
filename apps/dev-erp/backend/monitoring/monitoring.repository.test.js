import test from "node:test";
import assert from "node:assert/strict";
import { createMonitoringRepository } from "./monitoring.repository.js";

test("identity reads do not include historical checks", async () => {
  let query;
  const repository = createMonitoringRepository({ prisma: { monitoredService: { findUnique: async (args) => { query = args; return { id: 7, key: "api" }; } } } });
  assert.deepEqual(await repository.findServiceById(7), { id: 7, key: "api" });
  assert.deepEqual(query, { where: { id: 7 }, select: { id: true, key: true } });
});

test("history reads require a time boundary and omit diagnostics", async () => {
  let query;
  const repository = createMonitoringRepository({ prisma: { monitoredService: { findMany: async (args) => { query = args; return []; } } } });
  assert.throws(() => repository.listServices(), /valid start date/);
  const since = new Date("2026-12-01T00:00:00Z");
  await repository.listServices({ since, keys: ["api", "database"] });
  assert.deepEqual(query.where, { key: { in: ["api", "database"] } });
  assert.deepEqual(query.include.checks.where, { startedAt: { gte: since } });
  assert.deepEqual(Object.keys(query.include.checks.select).sort(), ["completedAt", "httpStatus", "latencyMs", "startedAt", "status"]);
});

test("incident status reads project only status", async () => {
  let query;
  const repository = createMonitoringRepository({ prisma: { healthCheck: { findMany: async (args) => { query = args; return []; } } } });
  await repository.getRecentChecks(7, 288);
  assert.deepEqual(query.select, { status: true });
  assert.equal(query.take, 288);
});
