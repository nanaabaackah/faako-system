import assert from "node:assert/strict";
import test from "node:test";
import { createPublicInvoicePaymentHandler, describeOnlinePayment } from "./publicInvoicePayment.js";

const NOW = new Date("2026-12-21T12:00:00Z");
const baseInvoice = {
  id: 5, organizationId: 7, invoiceNumber: "INV-5", status: "SENT", currency: "GHS", total: "1500.00", creditedAmount: "300.00", paidAmount: "1000.00",
  clientEmail: "client@example.invalid", viewTokenIssuedByUserId: 3, viewTokenExpiresAt: new Date("2026-12-23T00:00:00Z"),
};
const pending = (overrides = {}) => ({
  id: 1, reference: "DEV-open", organizationId: 7, invoiceId: 5, status: "PENDING", amountPesewas: 20000n, currency: "GHS",
  checkoutUrl: "https://checkout.paystack.com/open", createdAt: new Date("2026-12-21T11:00:00Z"), ...overrides,
});

const run = async ({ invoice = baseInvoice, open = [], config = { secretKey: "sk_test_x", callbackUrl: "https://erp.example/api/public/paystack/callback" }, settle, createLink, body } = {}) => {
  const calls = { created: [], settled: [], retired: [], receipts: [], audits: [] };
  const queue = [...open];
  const handler = createPublicInvoicePaymentHandler({
    prisma: { devErpPaystackPaymentIntent: { findFirst: async ({ where }) => {
      assert.equal(where.organizationId, 7);
      assert.equal(where.invoiceId, 5);
      return queue.length ? queue.shift() : null;
    } } },
    resolveInvoiceWithToken: async (token) => (token === "good" ? invoice : null),
    getConfig: () => config, environment: "test", now: () => NOW,
    gatewayFactory: () => ({}),
    settle: async (args) => { calls.settled.push(args.reference); return settle ? settle() : { settled: false, providerStatus: "abandoned" }; },
    retireLink: async (args) => { calls.retired.push([args.reference, args.status]); },
    createLink: async (args) => {
      calls.created.push(args);
      return createLink ? createLink() : { reference: "DEV-new", status: "PENDING", checkoutUrl: "https://checkout.paystack.com/new", amountPesewas: 20000, currency: "GHS" };
    },
    deliverReceipt: async (reference) => { calls.receipts.push(reference); },
    writeAuditLog: async (_prisma, event) => { calls.audits.push(event); },
  });
  const res = { statusCode: 200, body: null, headers: {}, set(k, v) { this.headers[k] = v; return this; }, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ params: { token: "good" }, headers: {}, body }, res);
  return { res, calls };
};

test("a client pays the balance after payments and credits, never a browser-supplied amount", async () => {
  const { res, calls } = await run({ body: { amount: "1.00", invoiceId: 99, organizationId: 8 } });
  assert.deepEqual(res.body, { checkoutUrl: "https://checkout.paystack.com/new", amount: 200, currency: "GHS" });
  assert.equal(res.headers["Cache-Control"], "no-store");
  const [args] = calls.created;
  assert.deepEqual([args.amount, args.invoiceId, args.organizationId, args.userId], ["200.00", 5, 7, 3]);
  assert.equal(calls.audits[0].action, "PAYSTACK_LINK_CREATED_BY_CLIENT");
  assert.equal(calls.audits[0].actorType, "client");
  assert.equal(JSON.stringify(calls.audits[0]).includes("client@example.invalid"), false);
});

test("an open link is checked and reused instead of creating a second checkout", async () => {
  const { res, calls } = await run({ open: [pending()] });
  assert.equal(res.body.checkoutUrl, "https://checkout.paystack.com/open");
  assert.deepEqual(calls.settled, ["DEV-open"]);
  assert.equal(calls.created.length, 0);
});

test("an open link that was already paid is posted, not charged again", async () => {
  const { res, calls } = await run({ open: [pending()], settle: () => ({ settled: true }) });
  assert.deepEqual(res.body, { paid: true });
  assert.deepEqual(calls.receipts, ["DEV-open"]);
  assert.equal(calls.created.length, 0);
});

test("a stale unpaid link expires and is replaced; one still in progress is not", async () => {
  const old = pending({ createdAt: new Date("2026-12-19T11:00:00Z") });
  const replaced = await run({ open: [old] });
  assert.deepEqual(replaced.calls.retired, [["DEV-open", "EXPIRED"]]);
  assert.equal(replaced.res.body.checkoutUrl, "https://checkout.paystack.com/new");
  const ongoing = await run({ open: [old], settle: () => ({ settled: false, providerStatus: "ongoing" }) });
  assert.equal(ongoing.calls.retired.length, 0);
  assert.equal(ongoing.calls.created.length, 0);
});

test("payments in review or reversed are never collected again", async () => {
  for (const options of [
    { open: [pending({ status: "NEEDS_REVIEW" })] },
    { open: [pending()], settle: () => ({ settled: false, needsReview: true }) },
    { open: [pending()], settle: () => ({ settled: false, providerStatus: "reversed" }) },
  ]) {
    const { res, calls } = await run(options);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "PAYMENT_CONFIRMING");
    assert.equal(calls.created.length, 0);
  }
});

test("a double click returns the link the first click created", async () => {
  const conflict = () => { throw Object.assign(new Error("An existing payment link requires settlement"), { status: 409 }); };
  const { res } = await run({ open: [null, pending()], createLink: conflict });
  assert.equal(res.body.checkoutUrl, "https://checkout.paystack.com/open");
  const preparing = await run({ open: [null, pending({ checkoutUrl: null })], createLink: conflict });
  assert.equal(preparing.res.body.code, "PAYMENT_RETRY");
});

test("ineligible invoices and links are refused before Paystack is called", async () => {
  for (const change of [
    { status: "DRAFT" }, { status: "QUOTATION" }, { status: "VOID" }, { status: "DECLINED" }, { currency: "CAD" },
    { clientEmail: null }, { viewTokenIssuedByUserId: null }, { paidAmount: "1200.00" }, { paidAmount: "1199.50" },
  ]) {
    const { res, calls } = await run({ invoice: { ...baseInvoice, ...change } });
    assert.equal(res.body.code, "PAYMENT_UNAVAILABLE", JSON.stringify(change));
    assert.equal(calls.created.length + calls.settled.length, 0);
  }
  assert.equal((await run({ config: null })).res.body.code, "PAYMENT_UNAVAILABLE");
  assert.equal((await run({ invoice: null })).res.statusCode, 404);
  assert.equal((await run({ invoice: { ...baseInvoice, viewTokenExpiresAt: new Date("2026-12-20T00:00:00Z") } })).res.statusCode, 410);
  assert.deepEqual((await run({ invoice: { ...baseInvoice, status: "PAID" } })).res.body, { paid: true });
});

test("provider failures return a generic message", async () => {
  const { res } = await run({ createLink: () => { throw new Error("sk_test_secret leaked detail"); } });
  assert.equal(res.statusCode, 503);
  assert.equal(JSON.stringify(res.body).includes("leaked"), false);
});

test("the invoice page is offered the amount the checkout will actually collect", async () => {
  const prisma = (row) => ({ devErpPaystackPaymentIntent: { findFirst: async () => row } });
  const fresh = (overrides) => pending({ createdAt: new Date(), ...overrides });
  const describe = (row, invoice = baseInvoice, enabled = true) => describeOnlinePayment({ prisma: prisma(row), invoice, enabled });
  assert.deepEqual(await describe(null), { state: "available", amount: 200 });
  assert.deepEqual(await describe(fresh({ amountPesewas: 5000n })), { state: "available", amount: 50 });
  assert.deepEqual(await describe(fresh({ status: "NEEDS_REVIEW" })), { state: "confirming", amount: null });
  assert.equal((await describe(null, { ...baseInvoice, status: "PAID" })).state, "unavailable");
  assert.equal((await describe(null, baseInvoice, false)).state, "unavailable");
});
