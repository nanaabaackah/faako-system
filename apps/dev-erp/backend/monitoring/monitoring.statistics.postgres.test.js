import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { aggregateTimeline, calculateLatencyMetrics, calculateUptimePercentage } from "./monitoring.aggregation.js";
import { readServiceStatistics } from "./monitoring.statistics.js";
import { archiveMonitoringBatch } from "./monitoring.retention.js";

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

test("PostgreSQL archival preserves totals, protects open incidents and is repeatable", { skip: !databaseUrl, timeout: 30_000 }, async () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  // All fixture tables are session-local. Even the destructive branch of the
  // real archival SQL cannot access public monitoring records in this rehearsal.
  try {
    await client.query(`CREATE TEMP TABLE "HealthCheck" (
      id integer PRIMARY KEY, "serviceId" integer NOT NULL, status text NOT NULL,
      "latencyMs" integer, "startedAt" timestamp(3) NOT NULL
    )`);
    await client.query(`CREATE TEMP TABLE "MonitoringIncident" (
      "serviceId" integer NOT NULL, status text NOT NULL
    )`);
    await client.query(`CREATE TEMP TABLE "MonitoringCheckRollup" (
      "serviceId" integer NOT NULL, granularity text NOT NULL CHECK (granularity IN ('hour', 'day')),
      "bucketStart" timestamp(3) NOT NULL, status text NOT NULL,
      "sampleCount" bigint NOT NULL CHECK ("sampleCount" > 0),
      "latencyCount" bigint NOT NULL, "latencySum" bigint NOT NULL,
      "minLatencyMs" integer, "maxLatencyMs" integer,
      PRIMARY KEY ("serviceId", granularity, "bucketStart", status),
      CHECK ("latencyCount" >= 0 AND "latencyCount" <= "sampleCount" AND "latencySum" >= 0)
    )`);
    await client.query(`INSERT INTO "HealthCheck" VALUES
      (1, 7, 'HEALTHY', 10, '2026-09-01 01:01'),
      (2, 7, 'HEALTHY', 30, '2026-09-01 01:02'),
      (3, 7, 'HEALTHY', NULL, '2026-09-01 01:03'),
      (4, 7, 'DOWN', 80, '2026-09-01 02:00'),
      (5, 8, 'DOWN', 99, '2026-09-01 01:00'),
      (6, 9, 'DOWN', 99, '2026-09-01 01:00'),
      (7, 7, 'HEALTHY', 50, '2026-12-07 01:00'),
      (8, 7, 'HEALTHY', 60, '2026-10-09 12:10')`);
    await client.query(`INSERT INTO "MonitoringIncident" VALUES (8, 'OPEN'), (9, 'ACKNOWLEDGED')`);
    const prisma = { $transaction: async (work, options) => {
      assert.equal(options.isolationLevel, "Serializable");
      await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      try {
        const result = await work({ $queryRaw: async (parts, ...parameters) => {
          const sql = parts.reduce((text, part, index) => text + (index ? `$${index}` : "") + part, "");
          return (await client.query(sql, parameters)).rows;
        } });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    } };
    const now = new Date("2026-12-08T12:30:00Z");
    await assert.rejects(archiveMonitoringBatch({ prisma, now, allowDeletion: true }), /verified backup/);
    // This flag authorizes only synthetic test data, not a real database backup.
    const archive = () => archiveMonitoringBatch({ prisma, now, batchSize: 2, allowDeletion: true, backupVerified: true });
    assert.equal((await archive()).deleted, 2);
    assert.equal((await archive()).deleted, 2);
    assert.equal((await archive()).deleted, 0);
    const remaining = await client.query('SELECT id FROM "HealthCheck" ORDER BY id');
    assert.deepEqual(remaining.rows.map(({ id }) => id), [5, 6, 7, 8]);
    const summary = await client.query(`SELECT granularity,
      SUM("sampleCount")::int AS samples, SUM("latencyCount")::int AS measured,
      SUM("latencySum")::int AS latency, MIN("minLatencyMs") AS minimum, MAX("maxLatencyMs") AS maximum
      FROM "MonitoringCheckRollup" GROUP BY granularity ORDER BY granularity`);
    assert.deepEqual(summary.rows, [
      { granularity: "day", samples: 4, measured: 3, latency: 120, minimum: 10, maximum: 80 },
      { granularity: "hour", samples: 4, measured: 3, latency: 120, minimum: 10, maximum: 80 },
    ]);
    const merged = await client.query(`SELECT "sampleCount"::int AS samples, "latencyCount"::int AS measured
      FROM "MonitoringCheckRollup" WHERE granularity = 'hour' AND status = 'HEALTHY'`);
    assert.deepEqual(merged.rows, [{ samples: 3, measured: 2 }]);
  } finally {
    client.release();
    await pool.end();
  }
});
