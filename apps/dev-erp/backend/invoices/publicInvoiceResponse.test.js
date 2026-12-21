import assert from "node:assert/strict";
import test from "node:test";
import { createPublicInvoiceResponseHandler } from "./publicInvoiceResponse.js";

const now = new Date("2026-12-20T12:00:00Z");
const response = () => ({
  statusCode: 200, body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const setup = ({ invoice, updatedCount = 1 } = {}) => {
  const updates = [];
  const audits = [];
  const prisma = { invoice: { updateMany: async (args) => { updates.push(args); return { count: updatedCount }; } } };
  const respond = createPublicInvoiceResponseHandler({
    prisma, environment: "test", now: () => now,
    resolveInvoiceWithToken: async (token) => (token === "valid" ? invoice : null),
    writeAuditLog: async (_client, data, options) => { audits.push({ data, options }); return data; },
  });
  const call = async (kind, token = "valid") => {
    const res = response();
    await respond(kind)({ params: { token }, headers: { "x-request-id": "req-1" } }, res);
    return res;
  };
  return { call, updates, audits };
};
const quotation = { id: 5, organizationId: 7, invoiceNumber: "QUO-5", status: "QUOTATION", viewTokenExpiresAt: new Date("2026-12-21T00:00:00Z") };

test("a client can accept or decline a quotation once, with a conditional update and an audit event", async () => {
  for (const [kind, status, action] of [["accept", "ACCEPTED", "INVOICE_QUOTATION_ACCEPTED_BY_CLIENT"], ["decline", "DECLINED", "INVOICE_QUOTATION_DECLINED_BY_CLIENT"]]) {
    const s = setup({ invoice: quotation });
    const res = await s.call(kind);
    assert.equal(res.statusCode, 200);
    assert.equal(s.updates.length, 1);
    assert.equal(s.updates[0].where.id, 5);
    assert.equal(s.updates[0].where.status, "QUOTATION");
    assert.deepEqual(s.updates[0].where.devErpPaystackIntents, { none: { status: "PENDING" } });
    assert.equal(s.updates[0].data.status, status);
    assert.equal(s.updates[0].data.respondedAt, now);
    assert.equal(s.audits.length, 1);
    assert.equal(s.audits[0].data.action, action);
    assert.equal(s.audits[0].data.organizationId, 7);
    assert.equal(s.audits[0].data.actorType, "client");
    assert.equal(s.audits[0].options.environment, "test");
    assert.equal(JSON.stringify(s.audits[0]).includes("valid"), false, "the link token is never logged");
  }
});

test("issued invoices cannot be accepted or declined through the client link", async () => {
  for (const status of ["SENT", "OVERDUE", "PAID", "VOID", "DRAFT"]) {
    for (const kind of ["accept", "decline"]) {
      const s = setup({ invoice: { ...quotation, status } });
      const res = await s.call(kind);
      assert.equal(res.statusCode, 409);
      assert.match(res.body.error, /contact the sender/i);
      assert.equal(s.updates.length, 0);
      assert.equal(s.audits.length, 0);
    }
  }
});

test("already-answered, raced, expired and unknown links change nothing", async () => {
  for (const status of ["ACCEPTED", "DECLINED"]) {
    const s = setup({ invoice: { ...quotation, status } });
    const res = await s.call("decline");
    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /already been responded/i);
    assert.equal(s.updates.length, 0);
  }
  const raced = setup({ invoice: quotation, updatedCount: 0 });
  const racedRes = await raced.call("accept");
  assert.equal(racedRes.statusCode, 409);
  assert.equal(raced.audits.length, 0);
  const expired = setup({ invoice: { ...quotation, viewTokenExpiresAt: new Date("2026-12-19T00:00:00Z") } });
  const expiredRes = await expired.call("accept");
  assert.equal(expiredRes.statusCode, 410);
  assert.equal(expiredRes.body.expired, true);
  assert.equal(expired.updates.length, 0);
  const unknown = setup({ invoice: quotation });
  assert.equal((await unknown.call("accept", "other")).statusCode, 404);
  assert.throws(() => createPublicInvoiceResponseHandler({})("void"));
});
