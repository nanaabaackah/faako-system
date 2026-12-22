const DAY_MS = 24 * 60 * 60 * 1000;
const UNRESOLVED_STATUSES = ["OPEN", "ACKNOWLEDGED"];

// Read-only preflight. Do not delete data until historical aggregates,
// backup verification, and a bounded transactional cleanup are available.
export const previewMonitoringRetention = async ({ prisma, retentionDays = 60, now = new Date() }) => {
  if (!Number.isInteger(retentionDays) || retentionDays < 30 || retentionDays > 365) {
    throw new RangeError("Monitoring retention must be between 30 and 365 days.");
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError("A valid retention reference date is required.");
  }

  const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
  // Database-side counts avoid materialising potentially millions of check records.
  const rows = await prisma.healthCheck.groupBy({
    by: ["serviceId", "status"],
    where: { startedAt: { lt: cutoff } },
    _count: { _all: true },
  });
  const activeIncidents = await prisma.monitoringIncident.findMany({
    where: { status: { in: UNRESOLVED_STATUSES } },
    distinct: ["serviceId"],
    select: { serviceId: true },
  });
  const protectedServices = new Set(activeIncidents.map(({ serviceId }) => serviceId));
  const counts = { expired: 0, protected: 0, eligible: 0 };
  const byStatus = {};
  for (const row of rows) {
    const count = row._count._all;
    counts.expired += count;
    // Conservatively retain every older check for any service with an open
    // incident, not just the checks after the incident was opened.
    if (protectedServices.has(row.serviceId)) counts.protected += count;
    else {
      counts.eligible += count;
      byStatus[row.status] = (byStatus[row.status] || 0) + count;
    }
  }
  return {
    mode: "dry-run",
    retentionDays,
    cutoff: cutoff.toISOString(),
    ...counts,
    protectedServiceCount: protectedServices.size,
    eligibleByStatus: byStatus,
    deleted: 0,
  };
};


// Startup never calls this directly. Only the nightly run calls it, after an
// operator has recorded a checked backup restore (see parseBackupVerifiedOn).
// Both rollup granularities and the raw deletion commit in one transaction.
export const archiveMonitoringBatch = async ({
  prisma, retentionDays = 60, batchSize = 1000, now = new Date(),
  allowDeletion = false, backupVerified = false,
}) => {
  if (!Number.isInteger(retentionDays) || retentionDays < 30 || retentionDays > 365) {
    throw new RangeError("Monitoring retention must be between 30 and 365 days.");
  }
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 5000) {
    throw new RangeError("Monitoring retention batch size must be between 1 and 5000.");
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError("A valid retention reference date is required.");
  }
  if (allowDeletion !== true) return previewMonitoringRetention({ prisma, retentionDays, now });
  if (backupVerified !== true) throw new Error("A verified backup is required before monitoring deletion.");
  // Round down to the hour so that no partially expired hour is archived.
  const cutoff = new Date(Math.floor((now.getTime() - retentionDays * DAY_MS) / 3_600_000) * 3_600_000);

  return prisma.$transaction(async (tx) => {
    const [lock] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(84621, 60) AS acquired`;
    if (!lock?.acquired) return { mode: "archive", skipped: "busy", deleted: 0 };
    const [result] = await tx.$queryRaw`
      WITH candidates AS MATERIALIZED (
        SELECT h."id", h."serviceId", h."status", h."startedAt", h."latencyMs"
        FROM "HealthCheck" h
        WHERE h."startedAt" < ${cutoff}
          AND NOT EXISTS (
            SELECT 1 FROM "MonitoringIncident" i
            WHERE i."serviceId" = h."serviceId"
              AND i."status" IN ('OPEN', 'ACKNOWLEDGED')
          )
        ORDER BY h."startedAt", h."id"
        LIMIT ${batchSize}
        FOR UPDATE OF h SKIP LOCKED
      ), grouped AS MATERIALIZED (
        SELECT c."serviceId", g.granularity, date_trunc(g.granularity, c."startedAt") AS "bucketStart",
          c."status", COUNT(*) AS "sampleCount", COUNT(c."latencyMs") AS "latencyCount",
          COALESCE(SUM(c."latencyMs"), 0) AS "latencySum",
          MIN(c."latencyMs") AS "minLatencyMs", MAX(c."latencyMs") AS "maxLatencyMs"
        FROM candidates c CROSS JOIN (VALUES ('hour'), ('day')) AS g(granularity)
        GROUP BY c."serviceId", g.granularity, date_trunc(g.granularity, c."startedAt"), c."status"
      ), archived AS (
        INSERT INTO "MonitoringCheckRollup" AS r
          ("serviceId", "granularity", "bucketStart", "status", "sampleCount", "latencyCount", "latencySum", "minLatencyMs", "maxLatencyMs")
        SELECT "serviceId", granularity, "bucketStart", status, "sampleCount", "latencyCount", "latencySum", "minLatencyMs", "maxLatencyMs"
        FROM grouped
        ON CONFLICT ("serviceId", "granularity", "bucketStart", "status") DO UPDATE SET
          "sampleCount" = r."sampleCount" + EXCLUDED."sampleCount",
          "latencyCount" = r."latencyCount" + EXCLUDED."latencyCount",
          "latencySum" = r."latencySum" + EXCLUDED."latencySum",
          "minLatencyMs" = LEAST(r."minLatencyMs", EXCLUDED."minLatencyMs"),
          "maxLatencyMs" = GREATEST(r."maxLatencyMs", EXCLUDED."maxLatencyMs")
        RETURNING "serviceId"
      ), deleted AS (
        DELETE FROM "HealthCheck" h USING candidates c
        WHERE h."id" = c."id"
          AND (SELECT COUNT(*) FROM archived) = (SELECT COUNT(*) FROM grouped)
        RETURNING h."id"
      )
      SELECT (SELECT COUNT(*) FROM candidates)::int AS selected,
        (SELECT COUNT(*) FROM deleted)::int AS deleted,
        (SELECT COUNT(*) FROM grouped)::int AS groups,
        (SELECT COUNT(*) FROM archived)::int AS archived,
        COALESCE((SELECT SUM("sampleCount") FROM grouped WHERE granularity = 'hour'), 0)::int AS hourly,
        COALESCE((SELECT SUM("sampleCount") FROM grouped WHERE granularity = 'day'), 0)::int AS daily
    `;
    if (!result || result.selected !== result.deleted || result.groups !== result.archived
        || result.hourly !== result.selected || result.daily !== result.selected) {
      throw new Error("Monitoring archive verification failed; transaction rolled back.");
    }
    return { mode: "archive", retentionDays, cutoff: cutoff.toISOString(), ...result };
  }, { isolationLevel: "Serializable", timeout: 30_000 });
};


// Retain unread messages, active incidents and their evidence. Incident-linked
// event keys remain available for deduplication and escalation while the incident
// exists (including resolved incidents that may be reopened).
export const expireMonitoringRecords = async ({
  prisma, now = new Date(), retentionDays = 60, batchSize = 1000,
  allowDeletion = false, backupVerified = false,
}) => {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError("A valid retention reference date is required.");
  if (!Number.isInteger(retentionDays) || retentionDays < 30 || retentionDays > 365) throw new RangeError("Monitoring retention must be between 30 and 365 days.");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 5000) throw new RangeError("Monitoring retention batch size must be between 1 and 5000.");
  if (allowDeletion && !backupVerified) throw new Error("A verified backup is required before monitoring deletion.");

  const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
  const hourlyCutoff = new Date(Math.floor((now.getTime() - 90 * DAY_MS) / 3_600_000) * 3_600_000);
  const dailyCutoff = new Date(Math.floor((now.getTime() - 365 * DAY_MS) / DAY_MS) * DAY_MS);
  const noActiveIncidents = { service: { incidents: { none: { status: { in: UNRESOLVED_STATUSES } } } } };
  const hourly = { ...noActiveIncidents, granularity: "hour", bucketStart: { lt: hourlyCutoff } };
  const daily = { ...noActiveIncidents, granularity: "day", bucketStart: { lt: dailyCutoff } };
  const notifications = {
    createdAt: { lt: cutoff }, readAt: { lt: cutoff },
    incident: { status: { in: ["RESOLVED", "CLOSED"] }, updatedAt: { lt: cutoff } },
  };
  const suppressedEvents = { incidentId: null, eventType: "SUPPRESSED", deliveryStatus: "SKIPPED", createdAt: { lt: cutoff } };

  if (allowDeletion !== true) {
    const [hours, days, messages, suppressed] = await Promise.all([
      prisma.monitoringCheckRollup.count({ where: hourly }),
      prisma.monitoringCheckRollup.count({ where: daily }),
      prisma.monitoringNotification.count({ where: notifications }),
      prisma.alertEvent.count({ where: suppressedEvents }),
    ]);
    return { mode: "dry-run", eligible: { hourly: hours, daily: days, notifications: messages, suppressedEvents: suppressed }, deleted: 0 };
  }

  return prisma.$transaction(async (tx) => {
    const [lock] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(84621, 60) AS acquired`;
    if (!lock?.acquired) return { mode: "expire", skipped: "busy", deleted: 0 };
    const pruneRollups = async (where) => {
      const keys = await tx.monitoringCheckRollup.findMany({
        where, orderBy: [{ bucketStart: "asc" }, { serviceId: "asc" }, { status: "asc" }],
        take: batchSize, select: { serviceId: true, granularity: true, bucketStart: true, status: true },
      });
      return keys.length ? (await tx.monitoringCheckRollup.deleteMany({ where: { AND: [where, { OR: keys }] } })).count : 0;
    };
    const pruneRecords = async (model, where) => {
      const rows = await model.findMany({ where, orderBy: { id: "asc" }, take: batchSize, select: { id: true } });
      return rows.length ? (await model.deleteMany({ where: { AND: [where, { id: { in: rows.map((row) => row.id) } }] } })).count : 0;
    };
    const deletedByType = {
      hourly: await pruneRollups(hourly),
      daily: await pruneRollups(daily),
      notifications: await pruneRecords(tx.monitoringNotification, notifications),
      suppressedEvents: await pruneRecords(tx.alertEvent, suppressedEvents),
    };
    return { mode: "expire", deletedByType, deleted: Object.values(deletedByType).reduce((sum, count) => sum + count, 0) };
  }, { isolationLevel: "Serializable", timeout: 30_000 });
};

// One read-only snapshot for Settings. No caller-supplied policy or deletion
// flags are accepted, and the same reference instant is used for both previews.
export const buildMonitoringRetentionPreview = async ({ prisma, retentionDays = 60, now = new Date() }) => {
  const raw = await previewMonitoringRetention({ prisma, retentionDays, now });
  const expiry = await expireMonitoringRecords({ prisma, retentionDays, now });
  return {
    retentionDays,
    hourlyRetentionDays: 90,
    dailyRetentionDays: 365,
    previewedAt: now.toISOString(),
    raw,
    expiry: expiry.eligible,
    deletionEnabled: false,
  };
};

/**
 * The date an operator restored a backup into a separate database and checked it,
 * as YYYY-MM-DD. Archival runs only when this is a real date that is not in the future.
 */
export const parseBackupVerifiedOn = (value, now = new Date()) => {
  const text = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== text || date > now) return null;
  return text;
};

/**
 * One night's archival: summarise and delete expired checks, then remove expired
 * summaries and messages. Bounded, so a large backlog clears over several nights.
 */
export const runMonitoringArchival = async ({ prisma, retentionDays = 60, now = new Date(), batchSize = 1000, maxBatches = 50 }) => {
  const options = { prisma, retentionDays, now, batchSize, allowDeletion: true, backupVerified: true };
  const summary = { archivedChecks: 0, expired: { hourly: 0, daily: 0, notifications: 0, suppressedEvents: 0 }, batches: 0, complete: false };
  let checksDone = false;
  while (summary.batches < maxBatches) {
    summary.batches += 1;
    if (!checksDone) {
      const result = await archiveMonitoringBatch(options);
      if (result.skipped) return { ...summary, skipped: result.skipped };
      summary.archivedChecks += result.deleted;
      checksDone = result.selected < batchSize;
      continue;
    }
    const result = await expireMonitoringRecords(options);
    if (result.skipped) return { ...summary, skipped: result.skipped };
    for (const [type, count] of Object.entries(result.deletedByType)) summary.expired[type] += count;
    if (Object.values(result.deletedByType).every((count) => count < batchSize)) {
      summary.complete = true;
      break;
    }
  }
  return summary;
};

// Once per UTC day: a read-only preview, then archival only when a checked
// backup restore date was supplied.
export const startMonitoringRetentionPreviewScheduler = ({
  prisma, retentionDays = 60, logger, clock = () => new Date(),
  setTimer = setTimeout, clearTimer = clearTimeout, backupVerifiedOn = null,
}) => {
  let timer = null;
  let stopped = false;
  let running = false;
  let lastRun = null;
  const archive = async (now) => {
    try {
      const archival = await runMonitoringArchival({ prisma, retentionDays, now });
      lastRun = { at: now.toISOString(), ...archival };
      logger?.info({ eventName: "monitoring.retention.archived", summary: archival }, "Monitoring archival finished");
      return archival;
    } catch (error) {
      lastRun = { at: now.toISOString(), failed: true };
      logger?.warn({ eventName: "monitoring.retention.archive_failed", errorCode: error?.code || "RETENTION_ARCHIVE_FAILED" }, "Monitoring archival failed; nothing from the failed batch was removed");
      return null;
    }
  };
  const tick = async () => {
    if (stopped || running) return null;
    running = true;
    try {
      const now = clock();
      const summary = await previewMonitoringRetention({ prisma, retentionDays, now });
      logger?.info({ eventName: "monitoring.retention.preview", summary }, "Monitoring retention preview");
      return backupVerifiedOn ? { ...summary, archival: await archive(now) } : summary;
    } catch (error) {
      logger?.warn({ eventName: "monitoring.retention.preview_failed", errorCode: error?.code || "RETENTION_PREVIEW_FAILED" }, "Monitoring retention preview failed");
      return null;
    } finally {
      running = false;
    }
  };
  const schedule = () => {
    if (stopped) return;
    const now = clock();
    const next = new Date(now);
    next.setUTCHours(2, 0, 0, 0);
    if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
    timer = setTimer(async () => {
      timer = null;
      await tick();
      schedule();
    }, next.getTime() - now.getTime());
    timer?.unref?.();
  };
  schedule();
  return { tick, lastRun: () => lastRun, stop: () => { stopped = true; if (timer !== null) clearTimer(timer); timer = null; } };
};
