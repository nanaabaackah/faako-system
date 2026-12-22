import test from "node:test";
import assert from "node:assert/strict";
import { previewMonitoringRetention, archiveMonitoringBatch, expireMonitoringRecords, startMonitoringRetentionPreviewScheduler, buildMonitoringRetentionPreview, parseBackupVerifiedOn, runMonitoringArchival } from "./monitoring.retention.js";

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


test("archive is read-only by default and rejects deletion without verified backup", async () => {
  const prisma = {
    healthCheck: { groupBy: async () => [] },
    monitoringIncident: { findMany: async () => [] },
    $transaction: async () => { throw new Error("unexpected deletion transaction"); },
  };
  assert.equal((await archiveMonitoringBatch({ prisma })).mode, "dry-run");
  await assert.rejects(archiveMonitoringBatch({ prisma, allowDeletion: true }), /verified backup/);
  await assert.rejects(archiveMonitoringBatch({ prisma, batchSize: 5001 }), RangeError);
});

test("archive skips concurrent workers before writing anything", async () => {
  let calls = 0;
  const prisma = { $transaction: async (fn) => fn({ $queryRaw: async () => { calls += 1; return [{ acquired: false }]; } }) };
  assert.deepEqual(await archiveMonitoringBatch({ prisma, allowDeletion: true, backupVerified: true }), { mode: "archive", skipped: "busy", deleted: 0 });
  assert.equal(calls, 1);
});

test("archive verifies hourly and daily sample totals inside the transaction", async () => {
  let calls = 0;
  const prisma = { $transaction: async (fn, options) => {
    assert.equal(options.isolationLevel, "Serializable");
    return fn({ $queryRaw: async (parts, ...parameters) => {
      if (++calls === 1) return [{ acquired: true }];
      assert.match(parts.join("?"), /NOT EXISTS/);
      assert.match(parts.join("?"), /FOR UPDATE OF h SKIP LOCKED/);
      assert.match(parts.join("?"), /INSERT INTO "MonitoringCheckRollup"/);
      assert.deepEqual(parameters, [new Date("2026-10-09T02:00:00Z"), 100]);
      return [{ selected: 100, deleted: 100, groups: 12, archived: 12, hourly: 100, daily: 100 }];
    } });
  } };
  const result = await archiveMonitoringBatch({ prisma, batchSize: 100, now: new Date("2026-12-08T02:30:00Z"), allowDeletion: true, backupVerified: true });
  assert.equal(result.deleted, 100);
  assert.equal(result.cutoff, "2026-10-09T02:00:00.000Z");
});

test("mismatched rollup totals abort the transaction", async () => {
  let calls = 0;
  const prisma = { $transaction: async (fn) => fn({ $queryRaw: async () => ++calls === 1 ? [{ acquired: true }] : [{ selected: 100, deleted: 100, groups: 12, archived: 12, hourly: 99, daily: 100 }] }) };
  await assert.rejects(archiveMonitoringBatch({ prisma, allowDeletion: true, backupVerified: true }), /verification failed/);
});


test("nightly retention scheduler runs a preview at 02:00 UTC and does not overlap", async () => {
  let callback;
  let delay;
  let cleared = false;
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const prisma = {
    healthCheck: { groupBy: async () => { await pending; return []; } },
    monitoringIncident: { findMany: async () => [] },
    $transaction: async () => { throw new Error("preview must not start deletion"); },
  };
  const scheduler = startMonitoringRetentionPreviewScheduler({
    prisma, clock: () => new Date("2026-12-08T01:00:00Z"),
    setTimer: (fn, ms) => { callback = fn; delay = ms; return {}; },
    clearTimer: () => { cleared = true; },
  });
  try {
    assert.equal(delay, 3_600_000);
    assert.equal(typeof callback, "function");
    const first = scheduler.tick();
    assert.equal(await scheduler.tick(), null);
    release();
    assert.equal((await first).mode, "dry-run");
  } finally {
    release();
    scheduler.stop();
  }
  assert.equal(cleared, true);
  assert.equal(await scheduler.tick(), null);
});


test("expiry preview preserves unread messages, active incidents and incident-linked delivery keys", async () => {
  const queries = [];
  const count = async (query) => { queries.push(query.where); return 4; };
  const prisma = { monitoringCheckRollup: { count }, monitoringNotification: { count }, alertEvent: { count } };
  const now = new Date("2026-12-08T02:30:00Z");
  const result = await expireMonitoringRecords({ prisma, now });
  assert.equal(result.deleted, 0);
  assert.deepEqual(result.eligible, { hourly: 4, daily: 4, notifications: 4, suppressedEvents: 4 });
  assert.equal(queries[0].granularity, "hour");
  assert.equal(queries[0].bucketStart.lt.toISOString(), "2026-09-09T02:00:00.000Z");
  assert.deepEqual(queries[0].service.incidents.none.status.in, ["OPEN", "ACKNOWLEDGED"]);
  assert.equal(queries[1].bucketStart.lt.toISOString(), "2025-12-08T00:00:00.000Z");
  assert.equal(queries[2].readAt.lt.toISOString(), "2026-10-09T02:30:00.000Z");
  assert.deepEqual(queries[2].incident.status.in, ["RESOLVED", "CLOSED"]);
  assert.equal(queries[3].incidentId, null);
  assert.equal(queries[3].deliveryStatus, "SKIPPED");
  await assert.rejects(expireMonitoringRecords({ prisma, allowDeletion: true }), /verified backup/);
});

test("expiry removes only bounded selected keys and rechecks eligibility", async () => {
  const reads = [];
  const deletes = [];
  const model = (row) => ({
    findMany: async (query) => { reads.push(query); return [row]; },
    deleteMany: async (query) => { deletes.push(query); return { count: 1 }; },
  });
  const prisma = { $transaction: async (fn, options) => {
    assert.equal(options.isolationLevel, "Serializable");
    return fn({
      $queryRaw: async () => [{ acquired: true }],
      monitoringCheckRollup: model({ serviceId: 4, granularity: "hour", bucketStart: new Date("2025-01-01"), status: "HEALTHY" }),
      monitoringNotification: model({ id: 18 }),
      alertEvent: model({ id: 19 }),
    });
  } };
  const result = await expireMonitoringRecords({ prisma, batchSize: 5, allowDeletion: true, backupVerified: true });
  assert.equal(result.deleted, 4);
  assert.ok(reads.every((query) => query.take === 5));
  assert.deepEqual(deletes[2].where.AND[0], reads[2].where);
  assert.deepEqual(deletes[2].where.AND[1], { id: { in: [18] } });
  assert.deepEqual(deletes[3].where.AND[1], { id: { in: [19] } });
});

test("Settings preview reports archive and expiry eligibility without mutating records", async () => {
  const queries = [];
  const count = async (query) => { queries.push(query.where); return 2; };
  const prisma = {
    healthCheck: { groupBy: async () => [
      { serviceId: 1, status: "HEALTHY", _count: { _all: 20 } },
      { serviceId: 2, status: "DOWN", _count: { _all: 5 } },
    ] },
    monitoringIncident: { findMany: async () => [{ serviceId: 2 }] },
    monitoringCheckRollup: { count },
    monitoringNotification: { count },
    alertEvent: { count },
    $transaction: async () => { throw new Error("Preview must not write"); },
  };
  const now = new Date("2026-12-08T02:00:00Z");
  const result = await buildMonitoringRetentionPreview({ prisma, now });
  assert.equal(result.retentionDays, 60);
  assert.equal(result.hourlyRetentionDays, 90);
  assert.equal(result.dailyRetentionDays, 365);
  assert.equal(result.previewedAt, now.toISOString());
  assert.equal(result.raw.eligible, 20);
  assert.equal(result.raw.protected, 5);
  assert.equal(result.raw.deleted, 0);
  assert.equal(result.deletionEnabled, false);
  assert.deepEqual(result.expiry, { hourly: 2, daily: 2, notifications: 2, suppressedEvents: 2 });
  assert.equal(queries.length, 4);
});

test("archival needs a real, past restore-check date", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  assert.equal(parseBackupVerifiedOn("2026-12-22", now), "2026-12-22");
  assert.equal(parseBackupVerifiedOn(" 2026-12-01 ", now), "2026-12-01");
  for (const value of [undefined, "", "true", "22/12/2026", "2026-02-30", "2026-12-23"]) {
    assert.equal(parseBackupVerifiedOn(value, now), null, String(value));
  }
});

// A stand-in database: archive batches answer from `checks`, expiry from `expired`.
const archivalDatabase = ({ checks = [], expired = {}, acquired = true }) => {
  const calls = { archive: 0, expire: 0 };
  const records = (key) => ({
    findMany: async ({ take }) => Array.from({ length: Math.min(take, expired[key] ?? 0) }, (_, id) => ({ id, serviceId: id, granularity: key, bucketStart: new Date(0), status: "HEALTHY" })),
    deleteMany: async ({ where }) => {
      const count = where.AND[1].OR?.length ?? where.AND[1].id.in.length;
      expired[key] -= count;
      return { count };
    },
  });
  const prisma = {
    $transaction: async (fn) => {
      let raw = 0;
      const rollups = { hour: records("hourly"), day: records("daily") };
      return fn({
        $queryRaw: async () => {
          if (++raw === 1) return [{ acquired }];
          calls.archive += 1;
          const selected = checks.shift() ?? 0;
          return [{ selected, deleted: selected, groups: selected ? 1 : 0, archived: selected ? 1 : 0, hourly: selected, daily: selected }];
        },
        monitoringCheckRollup: {
          findMany: (query) => { calls.expire += query.where.granularity === "hour" ? 1 : 0; return rollups[query.where.granularity].findMany(query); },
          deleteMany: (query) => rollups[query.where.AND[0].granularity].deleteMany(query),
        },
        monitoringNotification: records("notifications"),
        alertEvent: records("suppressedEvents"),
      });
    },
  };
  return { prisma, calls };
};

test("archival summarises checks in batches, then removes expired records, and stops when done", async () => {
  const { prisma, calls } = archivalDatabase({ checks: [2, 2, 1], expired: { hourly: 3, daily: 0, notifications: 1, suppressedEvents: 0 } });
  const result = await runMonitoringArchival({ prisma, batchSize: 2, now: new Date("2026-12-22T02:00:00Z") });
  assert.equal(result.archivedChecks, 5);
  assert.deepEqual(result.expired, { hourly: 3, daily: 0, notifications: 1, suppressedEvents: 0 });
  assert.equal(result.complete, true);
  assert.equal(calls.archive, 3);
  assert.equal(calls.expire, 2);
});

test("archival stops at its batch limit and leaves the rest for the next night", async () => {
  const { prisma } = archivalDatabase({ checks: [2, 2, 2, 2] });
  const result = await runMonitoringArchival({ prisma, batchSize: 2, maxBatches: 3 });
  assert.equal(result.archivedChecks, 6);
  assert.equal(result.batches, 3);
  assert.equal(result.complete, false);
});

test("archival yields to a run already in progress", async () => {
  const { prisma, calls } = archivalDatabase({ checks: [2], acquired: false });
  const result = await runMonitoringArchival({ prisma, batchSize: 2 });
  assert.equal(result.skipped, "busy");
  assert.equal(result.archivedChecks, 0);
  assert.equal(calls.archive, 0);
});

test("the nightly run archives only with a restore-check date, and records the outcome", async () => {
  const logs = [];
  const logger = { info: (entry) => logs.push(entry.eventName), warn: (entry) => logs.push(entry.eventName) };
  const preview = { healthCheck: { groupBy: async () => [] }, monitoringIncident: { findMany: async () => [] } };
  const clock = () => new Date("2026-12-22T02:00:00Z");
  const timers = { setTimer: () => ({}), clearTimer: () => {} };

  const { prisma } = archivalDatabase({ checks: [3] });
  const on = startMonitoringRetentionPreviewScheduler({ prisma: { ...preview, ...prisma }, logger, clock, ...timers, backupVerifiedOn: "2026-12-22" });
  assert.equal(on.lastRun(), null);
  const result = await on.tick();
  on.stop();
  assert.equal(result.archival.archivedChecks, 3);
  assert.equal(on.lastRun().at, "2026-12-22T02:00:00.000Z");
  assert.equal(on.lastRun().complete, true);
  assert.deepEqual(logs, ["monitoring.retention.preview", "monitoring.retention.archived"]);

  logs.length = 0;
  const failing = startMonitoringRetentionPreviewScheduler({
    prisma: { ...preview, $transaction: async () => { throw new Error("database unavailable"); } }, logger, clock, ...timers, backupVerifiedOn: "2026-12-22",
  });
  assert.equal((await failing.tick()).archival, null);
  failing.stop();
  assert.equal(failing.lastRun().failed, true);
  assert.deepEqual(logs, ["monitoring.retention.preview", "monitoring.retention.archive_failed"]);
});
