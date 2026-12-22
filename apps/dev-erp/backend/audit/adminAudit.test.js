import assert from "node:assert/strict";
import test from "node:test";
import { createAdminAudit, describeChanges } from "./adminAudit.js";

test("only named fields that differ are reported", () => {
  const day = new Date("2026-12-21T00:00:00.000Z");
  assert.deepEqual(
    describeChanges(
      { status: "PENDING", amount: { toFixed: () => "10.00", toString: () => "10" }, dueAt: day, password: "a" },
      { status: "PAID", amount: { toFixed: () => "10.00", toString: () => "10" }, dueAt: new Date(day), password: "b" },
      ["status", "amount", "dueAt"]
    ),
    { status: { from: "PENDING", to: "PAID" } }
  );
  assert.deepEqual(describeChanges(null, { timezone: "Africa/Accra" }, ["timezone"]), {
    timezone: { from: null, to: "Africa/Accra" },
  });
});

test("the actor comes from the session, and the target organisation can be named", async () => {
  const calls = [];
  const audit = createAdminAudit({
    prisma: {},
    environment: "test",
    writeAuditLog: (_prisma, event, options) => calls.push({ event, options }),
  });
  const req = { user: { userId: 7, organizationId: 2, fullName: "Ama Admin" }, headers: { "x-request-id": "r1" }, ip: "127.0.0.1" };
  await audit(req, { action: "USER_DELETED", targetType: "user", targetId: 9, userId: 99 });
  await audit(req, { action: "ACCOUNTING_ENTRY_UPDATED", organizationId: 5 });
  assert.equal(calls[0].event.userId, 7);
  assert.equal(calls[0].event.organizationId, 2);
  assert.equal(calls[0].event.requestId, "r1");
  assert.equal(calls[1].event.organizationId, 5);
  assert.equal(calls[0].options.environment, "test");
});
