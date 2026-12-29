import assert from "node:assert/strict";
import test from "node:test";

const {
  RETENTION_RULES,
  applyRetention,
  countQuery,
  cutoffFor,
  deleteQuery,
  parseMode,
  planRetention,
  resolveLoadedTarget,
  resolveTarget,
} = await import("./retentionPurge.mjs");

const fakeClient = (counts = {}) => {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      const rule = RETENTION_RULES.find((entry) => sql.includes(`FROM "${entry.table}"`));
      if (sql.startsWith("SELECT")) return { rows: [{ n: counts[rule.key] ?? 0 }] };
      if (sql.startsWith("DELETE")) return { rowCount: counts[rule.key] ?? 0 };
      return { rows: [], rowCount: 0 };
    },
  };
};

test("only the four agreed operational tables can be purged", () => {
  assert.deepEqual(
    RETENTION_RULES.map((rule) => [rule.key, rule.table, rule.keepDays]),
    [
      ["expiredSessions", "userSession", 30],
      ["staleRateLimitWindows", "apiRateLimitWindow", 1],
      ["lapsedInvitations", "userInvitation", 30],
      ["oldRailwayDeployEvents", "auditLog", 60],
    ],
  );
  for (const rule of RETENTION_RULES) {
    assert.doesNotMatch(rule.table, /stock|product|setting|^user$/i);
  }
});

test("audit log rule removes Railway system events only", () => {
  const rule = RETENTION_RULES.find((entry) => entry.table === "auditLog");
  assert.match(rule.where, /"organizationId" IS NULL/);
  assert.match(rule.where, /"source" = 'railway'/);
  assert.match(rule.where, /"action" LIKE 'RAILWAY\\_%'/);
  assert.match(rule.where, /"createdAt" < \$2/);
});

test("accepted invitations are kept", () => {
  const rule = RETENTION_RULES.find((entry) => entry.table === "userInvitation");
  assert.match(rule.where, /"acceptedAt" IS NULL/);
  assert.match(rule.where, /"organizationId" = \$1/);
});

test("every query takes the organisation and the cut-off, in that order", () => {
  for (const rule of RETENTION_RULES) {
    for (const sql of [countQuery(rule), deleteQuery(rule)]) {
      assert.match(sql, /\$1/);
      assert.match(sql, /\$2/);
    }
  }
});

test("cut-offs count back from now by each rule's keep period", () => {
  const now = new Date("2026-12-28T12:00:00.000Z");
  const byKey = Object.fromEntries(RETENTION_RULES.map((rule) => [rule.key, cutoffFor(rule, now).toISOString()]));
  assert.equal(byKey.expiredSessions, "2026-11-28T12:00:00.000Z");
  assert.equal(byKey.staleRateLimitWindows, "2026-12-27T12:00:00.000Z");
  assert.equal(byKey.oldRailwayDeployEvents, "2026-10-29T12:00:00.000Z");
});

test("counting runs read-only and always rolls back", async () => {
  const client = fakeClient({ expiredSessions: 3, oldRailwayDeployEvents: 5 });
  const plan = await planRetention(client, 1, { now: new Date("2026-12-28T00:00:00Z") });
  assert.equal(client.calls[0].sql, "BEGIN READ ONLY");
  assert.equal(client.calls.at(-1).sql, "ROLLBACK");
  assert.ok(client.calls.every(({ sql }) => !sql.startsWith("DELETE")));
  assert.deepEqual(plan.map((row) => row.wouldRemove), [3, 0, 0, 5]);
  assert.ok(client.calls.slice(1, -1).every(({ params }) => params[0] === 1 && params[1] instanceof Date));
});

test("removing commits once and writes one audit entry", async () => {
  const client = fakeClient({ expiredSessions: 2, staleRateLimitWindows: 4 });
  const entries = [];
  const result = await applyRetention(client, 1, {
    environment: "staging",
    writeAuditLog: async (_client, entry) => entries.push(entry),
  });
  assert.equal(result.total, 6);
  assert.equal(client.calls[0].sql, "BEGIN");
  assert.equal(client.calls.at(-1).sql, "COMMIT");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].action, "RETENTION_PURGE");
  assert.deepEqual(entries[0].metadata.removed, {
    expiredSessions: 2,
    staleRateLimitWindows: 4,
    lapsedInvitations: 0,
    oldRailwayDeployEvents: 0,
  });
});

test("nothing to remove writes no audit entry", async () => {
  const entries = [];
  const result = await applyRetention(fakeClient(), 1, {
    environment: "staging",
    writeAuditLog: async (_client, entry) => entries.push(entry),
  });
  assert.equal(result.total, 0);
  assert.equal(entries.length, 0);
});

test("a failed delete rolls everything back", async () => {
  const client = fakeClient({ expiredSessions: 1 });
  const original = client.query;
  client.query = async (sql, params) => {
    if (sql.startsWith("DELETE") && sql.includes('"userInvitation"')) throw new Error("boom");
    return original(sql, params);
  };
  await assert.rejects(applyRetention(client, 1, { environment: "staging", writeAuditLog: async () => {} }), /boom/);
  assert.equal(client.calls.at(-1).sql, "ROLLBACK");
});

test("removing needs --apply and the matching --confirm flag", () => {
  assert.deepEqual(parseMode([], "production"), { apply: false, confirmFlag: "--confirm-production" });
  assert.throws(() => parseMode(["--apply"], "production"), /--confirm-production is required/);
  assert.throws(() => parseMode(["--apply", "--confirm-staging"], "production"), /--confirm-production is required/);
  assert.equal(parseMode(["--apply", "--confirm-production"], "production").apply, true);
  assert.throws(() => parseMode(["--all"], "staging"), /unknown argument --all/);
});

test("deployed environments must run inside their own Railway service", () => {
  assert.throws(() => resolveTarget({ APP_ENV: "test" }), /APP_ENV must be/);
  assert.throws(
    () => resolveTarget({ APP_ENV: "production", RAILWAY_ENVIRONMENT_NAME: "staging", PUBLIC_ORGANIZATION_ID: "1" }),
    /Railway production service/,
  );
  assert.throws(() => resolveTarget({ APP_ENV: "development", PUBLIC_ORGANIZATION_ID: "0" }), /positive integer/);
  assert.deepEqual(
    resolveTarget({ APP_ENV: "staging", RAILWAY_ENVIRONMENT_NAME: "staging", REEBS_PUBLIC_ORGANIZATION_ID: "1" }),
    { environment: "staging", organizationId: 1 },
  );
});

test("the target is checked against the environment after the env files load", () => {
  const env = { APP_ENV: "development", REEBS_PUBLIC_ORGANIZATION_ID: "1" };
  assert.deepEqual(
    resolveLoadedTarget({ requestedEnvironment: undefined, runtimeEnvironment: "development", env }),
    { environment: "development", organizationId: 1 }
  );
  assert.deepEqual(
    resolveLoadedTarget({ requestedEnvironment: "development", runtimeEnvironment: "development", env }),
    { environment: "development", organizationId: 1 }
  );
  assert.throws(
    () => resolveLoadedTarget({ requestedEnvironment: "staging", runtimeEnvironment: "development", env }),
    /changed it to development/
  );
  assert.throws(
    () => resolveLoadedTarget({ requestedEnvironment: "", runtimeEnvironment: "staging", env }),
    /runtime resolved staging/
  );
  assert.throws(
    () => resolveLoadedTarget({ requestedEnvironment: "", runtimeEnvironment: "development", env: { APP_ENV: "development" } }),
    /must be a positive integer/
  );
  assert.throws(
    () => resolveLoadedTarget({
      requestedEnvironment: "production",
      runtimeEnvironment: "production",
      env: { APP_ENV: "production", REEBS_PUBLIC_ORGANIZATION_ID: "1" },
    }),
    /RAILWAY_ENVIRONMENT_NAME must be production/
  );
});
