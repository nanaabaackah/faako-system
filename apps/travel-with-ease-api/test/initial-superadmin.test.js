import test from "node:test";
import assert from "node:assert/strict";
import { Invitations } from "../src/onboarding/invitations.js";

const settings = { issuer: "https://synthetic.example.invalid", audience: "a".repeat(64) };
const identity = { ...settings, subject: "verified-operator", email: "dev.nanaabaackah@gmail.com" };
const org = "10000000-0000-4000-8000-000000000001";
const setup = () => ({ subject: identity.subject, expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(), approvalReference: "REVIEW-123" });

function fixture({ environment = "production", existing = false, wrongDb = false, authorization = setup() } = {}) {
  let used = existing;
  let inserts = 0;
  const audits = [];
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push(sql);
      if (sql.includes("activation_attempts")) return { rows: [{ attempts: 1 }] };
      if (sql.includes("FROM twe.environment_identity")) return { rows: [{ environment: wrongDb ? "staging" : environment, organisation_id: org }] };
      if (sql.includes("SELECT EXISTS")) return { rows: [{ used }] };
      if (sql.includes("INSERT INTO twe.staff_users")) {
        assert.match(sql, /'platform_admin',true/);
        assert.deepEqual(params.slice(1), [org, identity.issuer, identity.subject, identity.audience]);
        used = true; inserts++;
      }
      if (sql.includes("INSERT INTO twe.audit_records")) audits.push(params[3]);
      return { rows: [] };
    },
    release() {},
  };
  const pool = { query: client.query, connect: async () => client };
  return { service: new Invitations(pool, org, settings, environment, "", null, authorization), queries, audits, inserts: () => inserts };
}
test("initial setup requires exact signed developer identity, production and short-lived reviewed authorization", async () => {
  const f = fixture();
  assert.equal(f.service.superadminAuthorized(identity), true);
  for (const change of [{ subject: "other" }, { email: "other@example.invalid" }, { issuer: "wrong" }, { audience: "wrong" }]) {
    await assert.rejects(f.service.activateInitialSuperadmin({ ...identity, ...change }, "test"), { status: 403 });
  }
  for (const opts of [{ environment: "staging" }, { authorization: null }, { authorization: { ...setup(), expiresAt: new Date(Date.now()-1000).toISOString() } }, { authorization: { ...setup(), expiresAt: new Date(Date.now()+7200000).toISOString() } }, { authorization: { ...setup(), approvalReference: "" } }]) {
    const invalid = fixture(opts);
    await assert.rejects(invalid.service.activateInitialSuperadmin(identity, "test"), { status: 403 });
    assert.equal(invalid.inserts(), 0);
  }
  assert.equal(f.inserts(), 0);
});
test("bootstrap checks database identity and closes if any account or prior bootstrap exists", async () => {
  const existing = fixture({ existing: true });
  await assert.rejects(existing.service.activateInitialSuperadmin(identity, "test"), { status: 403 });
  assert.equal(existing.inserts(), 0);
  const wrong = fixture({ wrongDb: true });
  await assert.rejects(wrong.service.activateInitialSuperadmin(identity, "test"), /Database environment/);
  assert.equal(wrong.inserts(), 0);
});
test("bootstrap uses shared advisory lock, fixed role, audit records and refuses replay", async () => {
  const f = fixture();
  assert.deepEqual(await f.service.activateInitialSuperadmin(identity, "test"), { activated: true, role: "platform_admin" });
  assert.ok(f.queries.findIndex(sql => sql.includes("pg_advisory_xact_lock")) < f.queries.findIndex(sql => sql.includes("SELECT EXISTS")));
  assert.deepEqual(f.audits, ["staff.bootstrap.platform_admin", "staff.bootstrap.portal_confirmed"]);
  await assert.rejects(f.service.activateInitialSuperadmin(identity, "test-replay"), { status: 403 });
  assert.equal(f.inserts(), 1);
});
