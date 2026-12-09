import test from "node:test";
import assert from "node:assert/strict";
import { AccountPromotion, readAccountPromotionConfig, accountPromotionConfigIssue } from "../src/onboarding/account-promotion.js";

const source = { organisationId: "10000000-0000-4000-8000-000000000001", issuer: "https://synthetic.cloudflareaccess.com", audience: "a".repeat(64) };
const target = { ...source, organisationId: "10000000-0000-4000-8000-000000000002", audience: "b".repeat(64) };
const admin = { id: "20000000-0000-4000-8000-000000000001", role: "platform_admin", email: "dev.nanaabaackah@gmail.com" };
const owner = { id: "20000001-0000-4000-8000-000000000002", role: "owner", email: "nana@travelwitheasegh.com" };
const identity = (account, scope, subject) => ({ issuer: scope.issuer, audience: scope.audience, subject, email: account.email });
const authorization = () => readAccountPromotionConfig({
  TWE_ACCOUNT_PROMOTION_KEY: Buffer.alloc(32, 7).toString("base64url"),
  TWE_ACCOUNT_PROMOTION_CONFIG: JSON.stringify({ source, target, expiresAt: new Date(Date.now() + 3600000).toISOString(), approvalReference: "TEST-ACCOUNT-PROMOTION" }),
});
function fixture(auth = authorization()) {
  const staff = [], audits = [], profiles = [], queries = [];
  const staged = new Map([admin, owner].map(account => [account.id, { id: account.id, role: account.role, first_name: "Synthetic", appearance: "dark", photo_webp: Buffer.from("RIFF0000WEBP") }]));
  const db = (environment, scope) => {
    const client = { async query(sql, args = []) {
      queries.push({ environment, sql });
      if (sql.includes("FROM twe.environment_identity")) return { rows: [{ environment, organisation_id: scope.organisationId }] };
      if (sql.includes("LEFT JOIN twe.staff_profiles")) return { rows: staged.has(args[1]) ? [staged.get(args[1])] : [] };
      if (sql.includes("FROM twe.audit_records")) {
        const matches = audits.filter(a => a.org === args[0] && a.action === (args[1] || "staff.bootstrap.platform_admin") && (!args[2] || a.record === args[2]));
        return { rows: matches };
      }
      if (sql.includes("FROM twe.staff_users WHERE organisation_id=$1 FOR UPDATE")) return { rows: staff.slice() };
      if (sql.includes("FROM twe.staff_users WHERE id=$1")) return { rows: staff.filter(s => s.id === args[0] || (s.issuer === args[1] && s.subject === args[2])) };
      if (sql.includes("INSERT INTO twe.staff_users")) staff.push({ id: args[0], org: args[1], issuer: args[2], subject: args[3], audience: args[4], role: args[5], active: true });
      if (sql.includes("INSERT INTO twe.staff_profiles")) profiles.push(args);
      if (sql.includes("INSERT INTO twe.audit_records")) audits.push({ org: args[1], actor: args[2], action: args[3], record: args[4] });
      return { rows: [] };
    }, release() {} };
    return { query: client.query, connect: async () => client };
  };
  const exporter = new AccountPromotion(db("staging", source), source.organisationId, source, "staging", auth);
  const importer = new AccountPromotion(db("production", target), target.organisationId, target, "production", auth);
  const exportFor = account => exporter.exportAccount({ ...account, organisationId: source.organisationId }, identity(account, source, "staging-" + account.role), "export-test");
  const importFor = (account, bundle) => importer.importAccount(bundle, identity(account, target, "production-" + account.role), "import-test");
  return { exporter, importer, exportFor, importFor, staff, audits, profiles, queries };
}
test("promotion is disabled without exact configuration and rejects wrong signed identities and roles", async () => {
  const f = fixture();
  assert.equal(f.exporter.canExport({ ...admin, organisationId: source.organisationId }, identity(admin, source, "admin")), true);
  for (const change of [{ email: "test@example.invalid" }, { audience: target.audience }, { issuer: "https://other.cloudflareaccess.com" }]) {
    await assert.rejects(f.exporter.exportAccount({ ...admin, organisationId: source.organisationId }, { ...identity(admin, source, "admin"), ...change }, "test"), { status: 403 });
  }
  await assert.rejects(f.exporter.exportAccount({ ...admin, role: "owner", organisationId: source.organisationId }, identity(admin, source, "admin"), "test"), { status: 403 });
  assert.equal(fixture(null).importer.canImport(identity(admin, target, "admin")), false);
  const expired = authorization();
  expired.config.expiresAt = new Date(Date.now()-1000).toISOString();
  assert.equal(fixture(expired).exporter.canExport({ ...admin, organisationId: source.organisationId }, identity(admin, source, "admin")), false);
  assert.equal(readAccountPromotionConfig({}), null);
});
test("signed bundle cannot be modified, used by another identity, or used against another release", async () => {
  const f = fixture();
  const { bundle } = await f.exportFor(admin);
  const modified = { ...bundle, payload: bundle.payload.replace("platform_admin", "owner") };
  await assert.rejects(f.importFor(admin, modified), { status: 403 });
  await assert.rejects(f.importFor(owner, bundle), { status: 403 });
  await assert.rejects(f.importer.importAccount(bundle, identity(admin, source, "admin"), "wrong-aud"), { status: 403 });
  const other = authorization();
  other.config.approvalReference = "OTHER-RELEASE";
  await assert.rejects(fixture(other).importFor(admin, bundle), { status: 403 });
  assert.equal(f.staff.length, 0);
});
test("only the approved developer then Owner can migrate; preserve profile and reference, rebind production identity, reject replay", async () => {
  const f = fixture();
  const { bundle: adminBundle } = await f.exportFor(admin);
  const { bundle: ownerBundle } = await f.exportFor(owner);
  await assert.rejects(f.importFor(owner, ownerBundle), { status: 403 });
  assert.deepEqual(await f.importFor(admin, adminBundle), { activated: true, role: "platform_admin" });
  await assert.rejects(f.importFor(admin, adminBundle), { status: 403 });
  assert.deepEqual(await f.importFor(owner, ownerBundle), { activated: true, role: "owner" });
  await assert.rejects(f.importFor(owner, ownerBundle), { status: 403 });
  assert.deepEqual(f.staff.map(s => [s.id, s.org, s.audience, s.subject, s.role]), [
    [admin.id, target.organisationId, target.audience, "production-platform_admin", "platform_admin"],
    [owner.id, target.organisationId, target.audience, "production-owner", "owner"],
  ]);
  assert.equal(f.profiles[0][2], "STAFF-200000000000");
  assert.equal(f.profiles[0][3], "Synthetic");
  assert.equal(f.profiles[0][7], "dark");
  assert.deepEqual(f.profiles[0][8], Buffer.from("RIFF0000WEBP"));
  assert.ok(f.audits.some(a => a.action === "staff.bootstrap.account_promoted.platform_admin"));
  assert.ok(f.audits.some(a => a.action === "staff.bootstrap.account_promoted.owner"));
  assert.equal(f.queries.some(q => /INSERT INTO twe\.(staff_sessions|staff_invitations|support_grants)/.test(q.sql)), false);
});
test("existing production staff prevents initial migration", async () => {
  const f = fixture();
  f.staff.push({ id: owner.id, role: "owner", active: true });
  const { bundle } = await f.exportFor(admin);
  await assert.rejects(f.importFor(admin, bundle), { status: 403 });
  assert.equal(f.staff.length, 1);
});

test("configuration diagnostics disclose fixed reason codes, not secret inputs", () => {
  const auth = authorization();
  const good = { TWE_ACCOUNT_PROMOTION_KEY: auth.key.toString("base64url"), TWE_ACCOUNT_PROMOTION_CONFIG: JSON.stringify(auth.config) };
  assert.equal(accountPromotionConfigIssue(good), null);
  assert.equal(accountPromotionConfigIssue({}), "not_configured");
  assert.equal(accountPromotionConfigIssue({ ...good, TWE_ACCOUNT_PROMOTION_KEY: "private-invalid-key" }), "invalid_key");
  assert.equal(accountPromotionConfigIssue({ ...good, TWE_ACCOUNT_PROMOTION_CONFIG: "private-invalid-json" }), "invalid_json");
  for (const scope of ["source", "target"]) {
    const bad = { ...auth.config, [scope]: { ...auth.config[scope], audience: "unresolved-reference" } };
    assert.equal(accountPromotionConfigIssue({ ...good, TWE_ACCOUNT_PROMOTION_CONFIG: JSON.stringify(bad) }), "invalid_" + scope + "_scope");
  }
  assert.equal(accountPromotionConfigIssue({ ...good, TWE_ACCOUNT_PROMOTION_CONFIG: JSON.stringify({ ...auth.config, target: source }) }), "same_audience");
  const service = fixture(null).exporter;
  service.configIssue = "invalid_key";
  const actor = { ...admin, organisationId: source.organisationId };
  assert.deepEqual(service.exportStatus(actor, identity(admin, source, "admin")), { available: false, reason: "invalid_key" });
  assert.deepEqual(service.exportStatus(actor, { ...identity(admin, source, "admin"), email: "other@example.invalid" }), { available: false });
  service.configIssue = "not_configured";
  assert.deepEqual(service.exportStatus(actor, identity(admin, source, "admin")), { available: false });
});
