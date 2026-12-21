import assert from "node:assert/strict";
import test from "node:test";
import { PaystackGatewayError } from "./paystackGateway.js";
import { PAYSTACK_LINK_EXPIRY_MS, isPaystackLinkStale, retirePaystackLink } from "./paystackLifecycle.js";

const reference = "DEV-" + "d".repeat(64);
const now = new Date("2026-12-20T12:00:00Z");
const fresh = new Date(now.getTime() - 60 * 1000);
const stale = new Date(now.getTime() - PAYSTACK_LINK_EXPIRY_MS);
const baseIntent = {
  id: 5, reference, organizationId: 7, createdByUserId: 3, provider: "PAYSTACK", type: "INVOICE", invoiceId: 42,
  standalonePaymentId: null, status: "PENDING", amountPesewas: 1000n, currency: "GHS", checkoutUrl: "https://checkout.paystack.com/x", createdAt: fresh,
};

const fakePrisma = (intent, { raceLost = false } = {}) => {
  const state = { intent: { ...intent }, audits: [], updates: [] };
  const client = {
    devErpPaystackPaymentIntent: {
      findFirst: async ({ where }) => (where.reference === state.intent.reference && where.organizationId === state.intent.organizationId ? state.intent : null),
      updateMany: async ({ where, data }) => {
        state.updates.push({ where, data });
        if (raceLost || where.id !== state.intent.id || where.status !== state.intent.status) return { count: 0 };
        state.intent = { ...state.intent, ...data };
        return { count: 1 };
      },
    },
    auditLog: { create: async ({ data }) => { state.audits.push(data); return data; } },
  };
  client.$transaction = async fn => fn(client);
  return { client, state };
};
const gatewayReturning = (status) => ({ verify: async () => ({ status }) });
const retire = (prisma, gateway, extra = {}) => retirePaystackLink({ prisma, gateway, reference, organizationId: 7, userId: 9, status: "CANCELLED", now, ...extra });

test("cancelling checks Paystack and retires only links with no completed payment", async () => {
  for (const providerStatus of ["abandoned", "failed"]) {
    const { client, state } = fakePrisma(baseIntent);
    const link = await retire(client, gatewayReturning(providerStatus));
    assert.equal(link.status, "CANCELLED");
    assert.equal(link.checkoutUrl, null);
    assert.equal(state.intent.status, "CANCELLED");
    assert.equal(state.intent.lastProviderStatus, providerStatus);
    assert.equal(state.audits.length, 1);
    assert.equal(state.audits[0].action, "PAYSTACK_LINK_CANCELLED");
    assert.equal(state.audits[0].userId, 9);
    assert.equal(state.audits[0].targetId, "42");
  }
});

test("a link Paystack has never seen can be cancelled", async () => {
  const { client, state } = fakePrisma({ ...baseIntent, checkoutUrl: null });
  const notFound = Object.assign(new PaystackGatewayError("Paystack request failed", 502), { notFound: true, rejected: true });
  await retire(client, { verify: async () => { throw notFound; } });
  assert.equal(state.intent.status, "CANCELLED");
  assert.equal(state.intent.lastProviderStatus, "not_found");
});

test("paid or in-progress links are never cancelled", async () => {
  for (const providerStatus of ["success", "ongoing", "pending", "processing", "queued", "reversed", undefined]) {
    const { client, state } = fakePrisma(baseIntent);
    await assert.rejects(retire(client, gatewayReturning(providerStatus)), error => error.status === 409);
    assert.equal(state.intent.status, "PENDING");
    assert.equal(state.updates.length, 0);
    assert.equal(state.audits.length, 0);
  }
});

test("an uncertain provider failure leaves the link pending", async () => {
  const { client, state } = fakePrisma(baseIntent);
  await assert.rejects(retire(client, { verify: async () => { throw new PaystackGatewayError("Paystack request failed", 502); } }), error => error.status === 502);
  assert.equal(state.intent.status, "PENDING");
});

test("only pending links in the caller's organization can be retired", async () => {
  for (const status of ["SETTLED", "REFUNDED", "CANCELLED", "EXPIRED", "FAILED"]) {
    const { client } = fakePrisma({ ...baseIntent, status });
    await assert.rejects(retire(client, gatewayReturning("abandoned")), error => error.status === 409);
  }
  const { client } = fakePrisma(baseIntent);
  await assert.rejects(retire(client, gatewayReturning("abandoned"), { organizationId: 8 }), error => error.status === 404);
});

test("a concurrent settlement wins over cancellation", async () => {
  const { client, state } = fakePrisma(baseIntent, { raceLost: true });
  await assert.rejects(retire(client, gatewayReturning("abandoned")), error => error.status === 409);
  assert.equal(state.audits.length, 0);
});

test("expiry applies only after the expiry period and reuses a fresh provider observation", async () => {
  let verifications = 0;
  const gateway = { verify: async () => { verifications++; return { status: "abandoned" }; } };
  const early = fakePrisma(baseIntent);
  await assert.rejects(retire(early.client, gateway, { status: "EXPIRED", userId: null, providerStatus: "abandoned" }), error => error.status === 409);
  const due = fakePrisma({ ...baseIntent, createdAt: stale });
  const link = await retire(due.client, gateway, { status: "EXPIRED", userId: null, providerStatus: "abandoned" });
  assert.equal(link.status, "EXPIRED");
  assert.equal(verifications, 0);
  assert.equal(due.state.audits[0].action, "PAYSTACK_LINK_EXPIRED");
  assert.equal(due.state.audits[0].userId, 3);
  assert.equal(due.state.audits[0].actorType, "system");
});

test("staleness requires a pending link at least the expiry period old", () => {
  assert.equal(isPaystackLinkStale({ status: "PENDING", createdAt: stale }, now), true);
  assert.equal(isPaystackLinkStale({ status: "PENDING", createdAt: fresh }, now), false);
  assert.equal(isPaystackLinkStale({ status: "SETTLED", createdAt: stale }, now), false);
  assert.equal(isPaystackLinkStale({ status: "PENDING" }, now), false);
});
