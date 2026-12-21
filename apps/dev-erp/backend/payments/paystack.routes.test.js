import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { createPaystackHandlers, resolvePaystackTestConfig } from "./paystack.routes.js";

const reference = "DEV-" + "a".repeat(64);
const config = { secretKey: "sk_test_example", callbackUrl: "https://example.invalid/api/public/paystack/callback", webhookSecret: "whsec_testexample" };
const user = { userId: 1, organizationId: 7 };
const intent = { reference, organizationId: 7, provider: "PAYSTACK", type: "INVOICE", status: "PENDING", amountPesewas: 1000n };
const response = () => ({
  statusCode: 200, body: null,
  set() { return this; }, type() { return this; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
  send(body) { this.body = body; return this; },
  sendStatus(code) { this.statusCode = code; return this; },
});
const setup = (overrides = {}) => {
  let settlements = 0;
  let lookups = 0;
  const handlers = createPaystackHandlers({
    prisma: { devErpPaystackPaymentIntent: { findFirst: async ({ where }) => {
      lookups++;
      return where.reference === reference && (where.organizationId === undefined || where.organizationId === intent.organizationId) ? intent : null;
    } } },
    isGlobalAdmin: () => false, getConfig: () => config,
    gatewayFactory: () => ({}), settleInvoice: async () => { settlements++; return { settled: true }; },
    ...overrides,
  });
  return { handlers, settlements: () => settlements, lookups: () => lookups };
};
const next = (error) => { throw error; };

test("Paystack configuration is explicit, environment-specific, and fails closed", () => {
  const env = { DEV_ERP_PAYSTACK_ENABLED: "true", DEV_ERP_PAYSTACK_SECRET_KEY: config.secretKey, DEV_ERP_PAYSTACK_CALLBACK_URL: config.callbackUrl, DEV_ERP_PAYSTACK_WEBHOOK_SECRET: config.webhookSecret };
  assert.deepEqual(resolvePaystackTestConfig(env, false), config);
  assert.equal(resolvePaystackTestConfig(env, true), null);
  assert.equal(resolvePaystackTestConfig({ ...env, DEV_ERP_PAYSTACK_ENABLED: "false" }, false), null);
  assert.equal(resolvePaystackTestConfig({ ...env, DEV_ERP_PAYSTACK_SECRET_KEY: "sk_live_example" }, false), null);
  assert.equal(resolvePaystackTestConfig({ ...env, DEV_ERP_PAYSTACK_CALLBACK_URL: "http://example.invalid/api/public/paystack/callback" }, false), null);
  assert.equal(resolvePaystackTestConfig({ ...env, DEV_ERP_PAYSTACK_WEBHOOK_SECRET: "invalid" }, false), null);
});

test("staff read and reconciliation reject cross-organization references before settlement", async () => {
  const s = setup();
  for (const handler of [s.handlers.read, s.handlers.reconcile]) {
    const res = response();
    await handler({ user: { ...user, organizationId: 8 }, params: { reference } }, res, next);
    assert.equal(res.statusCode, 404);
  }
  assert.equal(s.settlements(), 0);
  const res = response();
  await s.handlers.reconcile({ user, params: { reference } }, res, next);
  assert.equal(res.statusCode, 200);
  assert.equal(s.settlements(), 1);
});

test("webhook rejects tampering before lookup and independently settles signed events", async () => {
  const s = setup();
  const body = { event: "charge.success", data: { reference, amount: 1 } };
  const rawBody = Buffer.from(JSON.stringify(body));
  const now = Math.floor(Date.now() / 1000);
  const signature = crypto.createHmac("sha512", config.webhookSecret).update(`${now}.`).update(rawBody).digest("hex");
  const req = { body, rawBody, get: name => name === "paystack-signature" ? `t=${now},v1=whk_test:${signature}` : undefined };
  const invalid = response();
  await s.handlers.webhook({ ...req, rawBody: Buffer.from("modified") }, invalid, next);
  assert.equal(invalid.statusCode, 401);
  assert.equal(s.lookups(), 0);
  const valid = response();
  await s.handlers.webhook(req, valid, next);
  assert.equal(valid.statusCode, 200);
  assert.equal(s.settlements(), 1);
});

test("public callback never settles or discloses payment information", () => {
  const s = setup();
  const res = response();
  s.handlers.callback({ query: { reference } }, res);
  assert.equal(s.lookups(), 0);
  assert.equal(s.settlements(), 0);
  assert.equal(res.body.includes(reference), false);
});

test("invoice link creation uses the persisted organization, not the request body", async () => {
  let received;
  const s = setup({
    prisma: { invoice: { findFirst: async ({ where }) => {
      assert.deepEqual(where, { id: 11, archivedAt: null, organizationId: 7 });
      return { organizationId: 7 };
    } } },
    createLink: async (args) => { received = args; return { reference }; },
  });
  const res = response();
  await s.handlers.createInvoice({ user, params: { id: "11" }, body: { organizationId: 8, amount: "10" }, get: () => "idempotency-key-123" }, res, next);
  assert.equal(res.statusCode, 200);
  assert.equal(received.organizationId, 7);
  assert.equal(received.invoiceId, 11);
  assert.equal(received.userId, 1);
});

test("standalone link creation respects the shared organization write guard", async () => {
  const s = setup({
    resolveOrganizationWriteScope: async () => ({ error: "Forbidden", status: 403 }),
    createLink: async () => { assert.fail("must not initialize"); },
  });
  const res = response();
  await s.handlers.createStandalone({ user, body: { organizationId: 8 } }, res, next);
  assert.equal(res.statusCode, 403);
});


test("invoice link list scopes the database query and returns bounded pages", async () => {
  let args;
  const s = setup({ prisma: {
    invoice: { findFirst: async ({ where }) => {
      assert.equal(where.organizationId, 7);
      return { organizationId: 7 };
    } },
    devErpPaystackPaymentIntent: { findMany: async (query) => {
      args = query;
      return Array.from({ length: 26 }, (_, i) => ({ ...intent, id: 100-i, invoiceId: 11, createdAt: new Date("2026-11-01") }));
    } },
  } });
  const res = response();
  await s.handlers.listInvoice({ user, params: { id: "11" }, query: { before: "101" } }, res, next);
  assert.equal(res.body.links.length, 25);
  assert.equal(res.body.nextBefore, 76);
  assert.equal(args.where.organizationId, 7);
  assert.equal(args.where.invoiceId, 11);
  assert.equal(args.where.id.lt, 101);
  assert.equal(args.take, 26);
});

test("standalone list denies another organization's scope before listing", async () => {
  const s = setup({ resolveOrganizationWriteScope: async () => ({ error: "Forbidden", status: 403 }) });
  const res = response();
  await s.handlers.listStandalone({ user, query: { organizationId: "8" } }, res, next);
  assert.equal(res.statusCode, 403);
});

test("disabled payment links do not query the database", async () => {
  const s = setup({ getConfig: () => null, prisma: {} });
  const res = response();
  await s.handlers.listInvoice({ user, params: { id: "11" } }, res, next);
  assert.deepEqual(res.body, { enabled: false, links: [], hasMore: false });
});

test("refund reconciliation denies cross-organization references before provider access", async () => {
  let calls = 0;
  const s = setup({ reconcileRefund: async args => { calls++; assert.equal(args.refundId, 7); return { processed: true }; } });
  const forbidden = response();
  await s.handlers.refund({ user: { ...user, organizationId: 8 }, params: { reference }, body: { refundId: "7" } }, forbidden, next);
  assert.equal(forbidden.statusCode, 404);
  assert.equal(calls, 0);
  const invalid = response();
  await s.handlers.refund({ user, params: { reference }, body: { refundId: "invalid" } }, invalid, next);
  assert.equal(invalid.statusCode, 400);
  assert.equal(calls, 0);
  const allowed = response();
  await s.handlers.refund({ user, params: { reference }, body: { refundId: "7" } }, allowed, next);
  assert.equal(allowed.body.processed, true);
  assert.equal(calls, 1);
});

test("production requires both flags and live credentials", () => {
  const env = { DEV_ERP_PAYSTACK_ENABLED: "true", DEV_ERP_PAYSTACK_LIVE_ENABLED: "true", DEV_ERP_PAYSTACK_SECRET_KEY: "sk_live_example", DEV_ERP_PAYSTACK_CALLBACK_URL: config.callbackUrl };
  assert.equal(resolvePaystackTestConfig(env, true).secretKey, "sk_live_example");
  assert.equal(resolvePaystackTestConfig(env, false), null);
  for (const overrides of [{ DEV_ERP_PAYSTACK_ENABLED: "false" }, { DEV_ERP_PAYSTACK_LIVE_ENABLED: "false" }, { DEV_ERP_PAYSTACK_SECRET_KEY: "sk_test_example" }]) assert.equal(resolvePaystackTestConfig({...env, ...overrides}, true), null);
});


test("standalone invoice creation is scoped, uses the persisted organization, and does not accept client-supplied amounts", async () => {
  let calls = 0;
  const s = setup({
    prisma: { devErpPaystackPaymentIntent: { findFirst: async ({ where }) => where.reference === reference && where.organizationId === 7 ? { ...intent, type: "STANDALONE", status: "SETTLED" } : null } },
    allocateReceipt: async args => {
      calls++;
      assert.equal(args.organizationId, 7);
      assert.equal(args.userId, user.userId);
      assert.equal(args.invoiceId, null);
      assert.equal(args.amount, undefined);
      return { created: true, invoiceId: 55, invoiceNumber: "INV-55" };
    },
  });
  const blocked = response();
  await s.handlers.allocate({ user: { ...user, organizationId: 8 }, params: { reference }, body: {} }, blocked, next);
  assert.equal(blocked.statusCode, 404);
  assert.equal(calls, 0);
  const allowed = response();
  await s.handlers.allocate({ user, params: { reference }, body: { amount: 1, organizationId: 8 } }, allowed, next);
  assert.equal(allowed.statusCode, 201);
  assert.equal(allowed.body.invoiceId, 55);
  assert.equal(calls, 1);
});

test("eligible standalone invoices use exact minor-unit balances and organization scope", async () => {
  let invoiceQuery;
  const settledStandalone = { ...intent, type: "STANDALONE", status: "SETTLED", amountPesewas: 1020n, currency: "GHS", customerEmail: "client@example.com" };
  const s = setup({ prisma: {
    devErpPaystackPaymentIntent: { findFirst: async ({ where }) => where.reference === reference && where.organizationId === 7 ? settledStandalone : null },
    invoice: { findMany: async query => {
      invoiceQuery = query;
      return [
        { id: 1, invoiceNumber: "INV-1", total: "10.30", paidAmount: "0.10", paymentLedgerActivatedAt: new Date() },
        { id: 2, invoiceNumber: "INV-2", total: "10.30", paidAmount: "0.11", paymentLedgerActivatedAt: new Date() },
        { id: 3, invoiceNumber: "INV-3", total: "10.30", paidAmount: "0.10", paymentLedgerActivatedAt: null },
      ];
    } },
  } });
  const res = response();
  await s.handlers.eligibleInvoices({ user, params: { reference } }, res, next);
  assert.equal(invoiceQuery.where.organizationId, 7);
  assert.equal(invoiceQuery.where.currency, "GHS");
  assert.deepEqual(res.body.invoices, [{ id: 1, invoiceNumber: "INV-1", balance: 10.2, balancePesewas: 1020 }]);
});

test("cancel is organization-scoped and delegates the Paystack check to the lifecycle", async () => {
  const calls = [];
  const s = setup({ retireLink: async (args) => { calls.push(args); return { reference, status: "CANCELLED" }; } });
  const foreign = response();
  await s.handlers.cancel({ user: { ...user, organizationId: 8 }, params: { reference } }, foreign, next);
  assert.equal(foreign.statusCode, 404);
  assert.equal(calls.length, 0);
  const res = response();
  await s.handlers.cancel({ user: { ...user, fullName: "Staff Member" }, params: { reference } }, res, next);
  assert.equal(res.body.status, "CANCELLED");
  assert.equal(calls[0].status, "CANCELLED");
  assert.equal(calls[0].organizationId, 7);
  assert.equal(calls[0].userId, 1);
  assert.equal(calls[0].actorLabel, "Staff Member");
  const refused = response();
  const paid = setup({ retireLink: async () => { throw Object.assign(new Error("This link has been paid. Verify the payment instead."), { status: 409 }); } });
  await paid.handlers.cancel({ user, params: { reference } }, refused, next);
  assert.equal(refused.statusCode, 409);
});

test("verifying a stale unpaid link expires it; fresh or paid links are left alone", async () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const run = async ({ createdAt, settleInvoice, retireLink }) => {
    const retired = [];
    const staleIntent = { ...intent, createdAt };
    const s = setup({
      now: () => now, settleInvoice,
      prisma: { devErpPaystackPaymentIntent: { findFirst: async () => staleIntent } },
      retireLink: retireLink || (async (args) => { retired.push(args); return { reference, status: "EXPIRED" }; }),
    });
    const res = response();
    await s.handlers.reconcile({ user, params: { reference } }, res, next);
    return { res, retired };
  };
  const old = new Date(now.getTime() - 25 * 60 * 60 * 1000);
  const recent = new Date(now.getTime() - 60 * 60 * 1000);
  const abandoned = async () => ({ settled: false, providerStatus: "abandoned" });

  const expired = await run({ createdAt: old, settleInvoice: abandoned });
  assert.equal(expired.res.body.expired, true);
  assert.equal(expired.retired[0].status, "EXPIRED");
  assert.equal(expired.retired[0].providerStatus, "abandoned");
  assert.equal(expired.retired[0].userId, null);

  const kept = await run({ createdAt: recent, settleInvoice: abandoned });
  assert.equal(kept.res.body.expired, undefined);
  assert.equal(kept.retired.length, 0);

  const inProgress = await run({ createdAt: old, settleInvoice: async () => ({ settled: false, providerStatus: "ongoing" }) });
  assert.equal(inProgress.retired.length, 0);

  const paid = await run({ createdAt: old, settleInvoice: async () => ({ settled: true }) });
  assert.equal(paid.retired.length, 0);

  const notFound = await run({ createdAt: old, settleInvoice: async () => { throw Object.assign(new Error("Paystack request failed"), { status: 502, notFound: true }); } });
  assert.equal(notFound.retired[0].providerStatus, "not_found");

  const raced = await run({ createdAt: old, settleInvoice: abandoned, retireLink: async () => { throw Object.assign(new Error("changed"), { status: 409 }); } });
  assert.equal(raced.res.statusCode, 200);
  assert.equal(raced.res.body.expired, undefined);
});

test("webhook acknowledges a payment held for review but asks Paystack to retry anything unresolved", async () => {
  const body = { event: "charge.success", data: { reference } };
  const rawBody = Buffer.from(JSON.stringify(body));
  const now = Math.floor(Date.now() / 1000);
  const signature = crypto.createHmac("sha512", config.webhookSecret).update(`${now}.`).update(rawBody).digest("hex");
  const req = { body, rawBody, get: name => name === "paystack-signature" ? `t=${now},v1=whk_test:${signature}` : undefined };
  let receipts = 0;
  for (const [result, expected] of [[{ settled: false, needsReview: true }, 200], [{ settled: false, providerStatus: "pending" }, 503]]) {
    const s = setup({ settleInvoice: async () => result, deliverReceipt: async () => { receipts++; } });
    const res = response();
    await s.handlers.webhook(req, res, next);
    assert.equal(res.statusCode, expected);
  }
  assert.equal(receipts, 0);
});

test("resending a receipt is tenant-scoped, confirmed when it may repeat, and audited", async () => {
  const audits = [];
  const calls = [];
  const prisma = {
    devErpPaystackPaymentIntent: { findFirst: async ({ where }) => (where.organizationId === intent.organizationId ? { ...intent, status: "SETTLED", invoiceId: 3 } : null) },
    auditLog: { create: async ({ data }) => audits.push(data) },
  };
  const s = setup({ prisma, deliverReceipt: async (_reference, options) => { calls.push(options); return options.acceptDuplicate ? { status: "SENT", resent: true } : { status: "REVIEW", needsConfirmation: true }; } });
  const send = async (body, as = user) => { const res = response(); await s.handlers.sendReceipt({ user: as, params: { reference }, body }, res, next); return res; };
  assert.equal((await send({ resend: true }, { ...user, organizationId: 8 })).statusCode, 404);
  assert.equal(calls.length, 0);
  assert.equal((await send({ resend: true })).statusCode, 409);
  assert.equal(audits.length, 0);
  assert.equal((await send({ resend: true, acceptDuplicate: true })).statusCode, 200);
  assert.deepEqual(audits.map(({ action, organizationId }) => [action, organizationId]), [["PAYSTACK_RECEIPT_RESENT", user.organizationId]]);
});
