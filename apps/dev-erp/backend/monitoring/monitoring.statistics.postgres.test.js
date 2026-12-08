import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { aggregateTimeline, calculateLatencyMetrics, calculateUptimePercentage } from "./monitoring.aggregation.js";
import { readServiceStatistics } from "./monitoring.statistics.js";

const databaseUrl = process.env.DEV_ERP_TEST_DATABASE_URL || "";
if (databaseUrl) {
  const parsed = new URL(databaseUrl);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)
      || !/(?:^|[_-])(test|tmp|disposable)(?:$|[_-])/i.test(parsed.pathname.slice(1))
      || [process.env.DATABASE_URL, process.env.DATABASE_URL_PRODUCTION].filter(Boolean).includes(databaseUrl)) {
    throw new Error("Monitoring integration tests require a disposable loopback test database.");
  }
}

test("PostgreSQL monitoring metrics match the existing calculations", { skip: !databaseUrl, timeout: 30_000 }, async () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Temporary table shadows the real table only inside this test session.
    await client.query(`CREATE TEMP TABLE "HealthCheck" (
      id integer PRIMARY KEY, "serviceId" integer NOT NULL, status text NOT NULL,
      "latencyMs" integer, "httpStatus" integer, "startedAt" timestamp(3) NOT NULL,
      "completedAt" timestamp(3) NOT NULL
    ) ON COMMIT DROP`);
    const now = new Date("2026-12-08T12:00:00Z");
    const samples = [
      ["HEALTHY", 10, 200, "2026-12-08T11:00:00Z"],
      ["UNKNOWN", null, null, "2026-12-08T11:15:00Z"],
      ["HEALTHY", 100, 200, "2026-12-08T11:59:10Z"],
      ["DOWN", 300, 503, "2026-12-08T11:59:20Z"],
      ["DOWN", null, 504, "2026-12-08T11:59:20Z"],
      ["DEGRADED", 200, 200, "2026-12-08T11:59:50Z"],
    ].map(([status, latencyMs, httpStatus, startedAt], index) => ({
      id: index + 1, status, latencyMs, httpStatus, startedAt: new Date(startedAt), completedAt: new Date(startedAt),
    }));
    for (const row of samples) {
      await client.query('INSERT INTO "HealthCheck" VALUES ($1, 7, $2, $3, $4, $5, $6)', [row.id, row.status, row.latencyMs, row.httpStatus, row.startedAt, row.completedAt]);
    }
    await client.query('INSERT INTO "HealthCheck" VALUES (99, 8, \'DOWN\', 999, 503, $1, $1)', [now]);
    const prisma = { $queryRaw: async (parts, ...parameters) => {
      const sql = parts.reduce((text, part, index) => text + (index ? `$${index}` : "") + part, "");
      return (await client.query(sql, parameters)).rows;
    } };
    for (const range of ["1h", "24h", "7d", "30d"]) {
      const result = await readServiceStatistics({ prisma, serviceId: 7, range, now });
      assert.deepEqual(result.timeline, aggregateTimeline(samples, range, now));
      assert.deepEqual(result.latencyMetrics, calculateLatencyMetrics(samples));
      assert.equal(result.uptimePercentage, calculateUptimePercentage(samples));
      assert.equal(result.status, "DEGRADED");
    }
    const empty = await readServiceStatistics({ prisma, serviceId: 99, now });
    assert.equal(empty.status, "UNKNOWN");
    assert.equal(empty.uptimePercentage, null);
    assert.deepEqual(empty.latencyMetrics, calculateLatencyMetrics([]));
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});
