import test from "node:test";
import assert from "node:assert/strict";
import { previewMonitoringRetention } from "./monitoring.retention.js";

test("retention preview defaults to 60 days, excludes active incidents and never deletes", async () => {
  let historyQuery;
  let incidentQuery;
  const prisma = {
    healthCheck: { groupBy: async (query) => {
      historyQuery = query;
      return [
        { serviceId: 1, status: "HEALTHY", _count: { _all: 80 } },
        { serviceId: 1, status: "DOWN", _count: { _all: 20 } },
        { serviceId: 2, status: "DOWN", _count: { _all: 30 } },
      ];
    } },
    monitoringIncident: { findMany: async (query) => {
      incidentQuery = query;
      return [{ serviceId: 2 }];
    } },
  };
  const result = await previewMonitoringRetention({ prisma, now: new Date("2026-12-06T02:00:00Z") });
  assert.equal(result.retentionDays, 60);
  assert.equal(result.cutoff, "2026-10-07T02:00:00.000Z");
  assert.equal(result.expired, 130);
  assert.equal(result.protected, 30);
  assert.equal(result.eligible, 100);
  assert.equal(result.deleted, 0);
  assert.deepEqual(result.eligibleByStatus, { HEALTHY: 80, DOWN: 20 });
  assert.deepEqual(historyQuery.where.startedAt, { lt: new Date(result.cutoff) });
  assert.deepEqual(incidentQuery.where.status.in, ["OPEN", "ACKNOWLEDGED"]);
});

test("retention preview rejects invalid policy parameters", async () => {
  await assert.rejects(previewMonitoringRetention({ prisma: {}, retentionDays: 0 }), RangeError);
  await assert.rejects(previewMonitoringRetention({ prisma: {}, now: new Date("invalid") }), TypeError);
});
