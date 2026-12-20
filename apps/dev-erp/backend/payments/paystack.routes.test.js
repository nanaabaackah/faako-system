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
