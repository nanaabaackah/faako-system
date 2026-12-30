import test from "node:test";
import assert from "node:assert/strict";
import { RetentionService, retentionPeriods } from "../src/retention/service.js";
import { ROLE_PERMISSIONS } from "../src/auth/permissions.js";

const org = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const pool = (handler) => {
  const calls = [];
  return { calls, query: async (sql, params) => { calls.push({ sql, params }); return handler(sql, params); } };
};

test("the approved periods are fixed in code", () => {
  assert.deepEqual({ ...retentionPeriods }, { unsuccessfulEnquiryDays: 90, completedTripMonths: 12, stagingTestDataDays: 60,
    bookingAttachmentDays: 30, securityAuditMonths: 12, expiredSessionDays: 7 });
});

test("only Owners and Superadmins manage retention", () => {
  assert.equal(ROLE_PERMISSIONS.owner.includes("retention.manage"), true);
  assert.equal(ROLE_PERMISSIONS.platform_admin.includes("retention.manage"), true);
  assert.equal(ROLE_PERMISSIONS.editor.includes("retention.manage"), false);
});

test("a counting run never calls an anonymising function", async () => {
  const db = pool(sql => ({ rows: [sql.includes("count(*)") ? { count: 2 } : { count: 3 }] }));
  const result = await new RetentionService(db, org, "production").run();
  assert.equal(result.dryRun, true);
  assert.equal(result.unsuccessfulEnquiries, 2);
  assert.equal(db.calls.some(({ sql }) => /retention_anonymise/.test(sql)), false);
  assert.ok(db.calls.filter(({ sql }) => /retention_(security_audit|staff_sessions)/.test(sql)).every(({ params }) => params[2] === true));
  assert.equal(db.calls.some(({ sql }) => /'staging'/.test(sql)), false, "Staging cleanup is never queried outside staging");
});

test("an enabled run anonymises each candidate through the database function", async () => {
  const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
  const db = pool(sql => {
    if (/retention_anonymise/.test(sql)) return { rows: [{ done: true }] };
    if (/retention_(security_audit|staff_sessions)/.test(sql)) return { rows: [{ count: 4 }] };
    if (sql.includes("count(*)")) return { rows: [{ count: 0 }] };
    if (sql.includes("FROM twe.enquiries e") && sql.includes("closed_at")) return { rows: ids.map(id => ({ id })) };
    return { rows: [] };
  });
  const result = await new RetentionService(db, org, "test", { enabled: true }).run();
  assert.equal(result.dryRun, false);
  assert.equal(result.unsuccessfulEnquiries, 2);
  const calls = db.calls.filter(({ sql }) => sql.includes("retention_anonymise_enquiry"));
  assert.deepEqual(calls.map(({ params }) => [params[2], params[3]]), ids.map(id => [id, "unsuccessful_enquiry"]));
  assert.equal(result.securityAuditEvents, 4);
});

test("a hold needs a reason and a real environment", async () => {
  assert.throws(() => new RetentionService({}, org, "prod"), /explicit tenant/);
  const service = new RetentionService(pool(() => ({ rows: [] })), org, "test");
  await assert.rejects(service.setHold({ type: "enquiry", id: org, hold: true }, { id: org }, "r"), { status: 400 });
  await assert.rejects(service.setHold({ type: "client", id: org, hold: false }, { id: org }, "r"), { status: 400 });
});
