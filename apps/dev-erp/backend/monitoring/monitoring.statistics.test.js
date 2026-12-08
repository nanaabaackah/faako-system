import test from "node:test";
import assert from "node:assert/strict";
import { readServiceStatistics } from "./monitoring.statistics.js";

test("database statistics fill missing buckets without transferring raw check records", async () => {
  const now = new Date("2026-12-08T12:00:00Z");
  let statement;
  const prisma = { $queryRaw: async (parts, ...params) => {
    statement = parts.join("?");
    assert.deepEqual(params, [new Date("2026-12-08T11:00:00Z"), 60_000, 7, new Date("2026-12-08T11:00:00Z"), now]);
    return [{
      status: "DOWN", current: 300, minimum: 100, maximum: 300, average: 200, p95: 300,
      olderAverage: 100, recentAverage: 300, uptimePercentage: 50,
      lastCheckedAt: now, lastSuccessfulAt: null, lastFailedAt: now,
      buckets: [{ index: 59, sampleCount: 2, latencyMs: 200, status: "DOWN", httpStatus: 503 }],
    }];
  } };
  const result = await readServiceStatistics({ prisma, serviceId: 7, range: "1h", now });
  assert.match(statement, /PERCENTILE_DISC/);
  assert.equal(result.timeline.length, 60);
  assert.equal(result.timeline[0].status, "UNKNOWN");
  assert.equal(result.timeline[0].sampleCount, 0);
  assert.equal(result.timeline[59].status, "DOWN");
  assert.equal(result.timeline[59].sampleCount, 2);
  assert.equal(result.timeline[59].incidentId, null);
  assert.equal(result.latencyMetrics.trend, "up");
  assert.equal(result.uptimePercentage, 50);
});

test("empty statistics preserve unknown status and null measurements", async () => {
  const prisma = { $queryRaw: async () => [{ status: null, olderAverage: null, recentAverage: null, buckets: [] }] };
  const result = await readServiceStatistics({ prisma, serviceId: 8, range: "30d" });
  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.uptimePercentage, null);
  assert.equal(result.latencyMetrics.p95, null);
  assert.equal(result.latencyMetrics.trend, "stable");
  assert.equal(result.timeline.length, 360);
});
