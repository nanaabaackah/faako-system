import { aggregateTimeline } from "./monitoring.aggregation.js";
import { TIMELINE_RANGES } from "./monitoring.constants.js";

// The database returns one summary and at most 360 populated timeline buckets
// per service, rather than transferring every check to the Node process.
export const readServiceStatistics = async ({ prisma, serviceId, range = "24h", now = new Date() }) => {
  const definition = TIMELINE_RANGES[range] || TIMELINE_RANGES["24h"];
  const since = new Date(now.getTime() - definition.durationMs);
  const [row] = await prisma.$queryRaw`
    WITH checks AS MATERIALIZED (
      SELECT "id", "status", "latencyMs", "httpStatus", "startedAt", "completedAt",
        FLOOR(EXTRACT(EPOCH FROM ("startedAt" - ${since}::timestamp)) * 1000 / ${definition.bucketMs}::numeric)::int AS bucket
      FROM "HealthCheck"
      WHERE "serviceId" = ${serviceId}::int AND "startedAt" >= ${since} AND "startedAt" < ${now}
    ), latency AS (
      SELECT "latencyMs",
        ROW_NUMBER() OVER (ORDER BY "startedAt", "id") AS position,
        COUNT(*) OVER () AS total
      FROM checks WHERE "latencyMs" IS NOT NULL
    ), latency_stats AS (
      SELECT MIN("latencyMs") AS minimum, MAX("latencyMs") AS maximum,
        ROUND(AVG("latencyMs"))::int AS average,
        PERCENTILE_DISC(0.95) WITHIN GROUP (ORDER BY "latencyMs") AS p95,
        AVG("latencyMs") FILTER (WHERE position <= total / 2)::double precision AS "olderAverage",
        AVG("latencyMs") FILTER (WHERE position > total / 2)::double precision AS "recentAverage"
      FROM latency
    ), bucket_totals AS (
      SELECT bucket, COUNT(*)::int AS "sampleCount", ROUND(AVG("latencyMs"))::int AS "latencyMs"
      FROM checks GROUP BY bucket
    ), bucket_status AS (
      SELECT DISTINCT ON (bucket) bucket, "status", "httpStatus"
      FROM checks
      ORDER BY bucket,
        CASE "status" WHEN 'DOWN' THEN 3 WHEN 'DEGRADED' THEN 2 WHEN 'HEALTHY' THEN 1 ELSE 0 END DESC,
        "startedAt", "id"
    )
    SELECT
      (SELECT "status"::text FROM checks ORDER BY "startedAt" DESC, "id" DESC LIMIT 1) AS status,
      (SELECT "completedAt" FROM checks ORDER BY "startedAt" DESC, "id" DESC LIMIT 1) AS "lastCheckedAt",
      (SELECT "completedAt" FROM checks WHERE "status" = 'HEALTHY' ORDER BY "startedAt" DESC, "id" DESC LIMIT 1) AS "lastSuccessfulAt",
      (SELECT "completedAt" FROM checks WHERE "status" = 'DOWN' ORDER BY "startedAt" DESC, "id" DESC LIMIT 1) AS "lastFailedAt",
      (SELECT "latencyMs" FROM checks WHERE "latencyMs" IS NOT NULL ORDER BY "startedAt" DESC, "id" DESC LIMIT 1) AS current,
      (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE "status" IN ('HEALTHY', 'DEGRADED')) /
        NULLIF(COUNT(*) FILTER (WHERE "status" <> 'UNKNOWN'), 0), 2)::double precision FROM checks) AS "uptimePercentage",
      latency_stats.*,
      COALESCE((SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
        'index', t.bucket, 'sampleCount', t."sampleCount", 'latencyMs', t."latencyMs",
        'status', s."status", 'httpStatus', s."httpStatus") ORDER BY t.bucket)
        FROM bucket_totals t JOIN bucket_status s USING (bucket)), '[]'::jsonb) AS buckets
    FROM latency_stats
  `;
  if (!row) throw new Error("Monitoring statistics query returned no summary.");
  const { olderAverage, recentAverage } = row;
  const trend = olderAverage === null || recentAverage === null ? "stable"
    : recentAverage > olderAverage * 1.1 ? "up"
    : recentAverage < olderAverage * 0.9 ? "down" : "stable";
  const timeline = aggregateTimeline([], range, now);
  for (const bucket of row.buckets || []) {
    if (Number.isInteger(bucket.index) && timeline[bucket.index]) {
      timeline[bucket.index] = { ...timeline[bucket.index], ...bucket };
    }
  }
  return {
    status: row.status || "UNKNOWN",
    latencyMs: row.current ?? null,
    latencyMetrics: { current: row.current ?? null, minimum: row.minimum ?? null, maximum: row.maximum ?? null,
      average: row.average ?? null, p95: row.p95 ?? null, trend },
    uptimePercentage: row.uptimePercentage ?? null,
    lastCheckedAt: row.lastCheckedAt ?? null,
    lastSuccessfulAt: row.lastSuccessfulAt ?? null,
    lastFailedAt: row.lastFailedAt ?? null,
    timeline,
  };
};
