import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  createPaystackGateway,
  parseGhsPesewas,
  verifyPaystackSignature,
  verifyPaystackWebhook,
  verifyPaystackWebhookSigningSecret,
} from "./paystackGateway.js";

test("GHS amounts use exact pesewas", () => {
  assert.equal(parseGhsPesewas("10.05"), 1005);
  assert.throws(() => parseGhsPesewas("1.005"));
  assert.throws(() => parseGhsPesewas("0"));
});
test("webhook signature requires matching raw body", () => {
  const raw = Buffer.from('{"event":"charge.success"}');
  const sig = crypto.createHmac("sha512", "secret").update(raw).digest("hex");
  assert.equal(verifyPaystackSignature(raw, sig, "secret"), true);
  assert.equal(verifyPaystackSignature(Buffer.from("different"), sig, "secret"), false);
});
test("timestamped webhook signatures require the signing secret and reject replays", () => {
  const raw = Buffer.from('{"event":"charge.success"}');
  const secret = "whsec_testexample";
  const now = 1765353600;
  const signature = crypto.createHmac("sha512", secret).update(`${now}.`).update(raw).digest("hex");
  const header = `t=${now},v1=whk_old:${"0".repeat(128)},v1=whk_current:${signature}`;
  assert.equal(verifyPaystackWebhookSigningSecret(raw, header, secret, now), true);
  assert.equal(verifyPaystackWebhookSigningSecret(raw, header, secret, now + 301), false);
  assert.equal(verifyPaystackWebhookSigningSecret(Buffer.from("different"), header, secret, now), false);
});
test("new webhook header cannot downgrade to a valid legacy signature", () => {
  const raw = Buffer.from('{"event":"charge.success"}');
  const legacy = crypto.createHmac("sha512", "sk_test_example").update(raw).digest("hex");
  assert.equal(verifyPaystackWebhook({
    rawBody: raw,
    signingHeader: `t=1765353600,v1=whk_current:${"0".repeat(128)}`,
    legacyHeader: legacy,
    webhookSecret: "whsec_testexample",
    secretKey: "sk_test_example",
    nowSeconds: 1765353600,
  }), false);
  assert.equal(verifyPaystackWebhook({ rawBody: raw, legacyHeader: legacy, secretKey: "sk_test_example" }), true);
});
test("initialize validates hosted checkout and reference", async () => {
  const gateway = createPaystackGateway({ secretKey: "test", fetchImpl: async () => ({
    ok: true, json: async () => ({ status: true, data: { reference: "INV-12345678", authorization_url: "https://checkout.paystack.com/abc", access_code: "abc" } }),
  }) });
  const result = await gateway.initialize({ reference: "INV-12345678", amountPesewas: 1000, email: "client@example.com", callbackUrl: "https://example.com/return" });
  assert.equal(result.reference, "INV-12345678");
});

test("test credentials reject non-test verification responses", async () => {
  const reference = "DEV-" + "a".repeat(64);
  for (const domain of ["live", undefined, "test"]) {
    const gateway = createPaystackGateway({ secretKey: "sk_test_example", fetchImpl: async () => ({
      ok: true, json: async () => ({ status: true, data: { reference, domain, status: "success", amount: 1000, currency: "GHS", paid_at: "2026-12-09T00:00:00Z" } }),
    }) });
    if (domain === "test") assert.equal((await gateway.verify(reference)).status, "success");
    else await assert.rejects(gateway.verify(reference), /environment mismatch/i);
  }
});

test("checkout rejects userinfo, alternate ports and lookalike domains", async () => {
  const reference = "DEV-" + "b".repeat(64);
  for (const authorization_url of ["https://user@checkout.paystack.com/abc", "https://checkout.paystack.com:8443/abc", "https://checkout.paystack.com.example.invalid/abc"]) {
    const gateway = createPaystackGateway({ secretKey: "test", fetchImpl: async () => ({
      ok: true, json: async () => ({ status: true, data: { reference, authorization_url } }),
    }) });
    await assert.rejects(gateway.initialize({ reference, amountPesewas: 1000, email: "client@example.invalid", callbackUrl: "https://example.invalid/callback" }), /untrusted checkout/i);
  }
});

test("refund fetch checks exact ID and test domain without initiating money movement", async () => {
  let seen;
  const gateway = createPaystackGateway({ secretKey: "sk_test_example", fetchImpl: async (url, options) => {
    seen = { url: String(url), method: options.method };
    return { ok: true, json: async () => ({ status: true, data: { id: 7, transaction: 12, domain: "test", amount: 100, currency: "GHS", status: "processed", refunded_at: "2026-12-08", updatedAt: "2026-12-09" } }) };
  } });
  const refund = await gateway.fetchRefund(7);
  assert.equal(refund.transactionId, 12);
  assert.equal(refund.processedAt, "2026-12-08");
  assert.equal(seen.url, "https://api.paystack.co/refund/7");
  assert.equal(seen.method, undefined);
  await assert.rejects(gateway.fetchRefund(8), /identity mismatch/i);
});

test("provider failures distinguish definitive refusals from uncertain outcomes", async () => {
  const reference = "DEV-" + "c".repeat(64);
  const failure = async (status, payload) => {
    const gateway = createPaystackGateway({ secretKey: "sk_test_example", fetchImpl: async () => ({ ok: status < 400, status, json: async () => payload }) });
    return gateway.verify(reference).then(() => assert.fail("expected rejection"), error => error);
  };
  const notFound = await failure(400, { status: false, message: "Transaction reference not found" });
  assert.equal(notFound.notFound, true);
  assert.equal(notFound.rejected, true);
  assert.equal(notFound.status, 502);
  const coded = await failure(404, { status: false, message: "Not available", code: "transaction_not_found" });
  assert.equal(coded.notFound, true);
  const duplicate = await failure(400, { status: false, message: "Duplicate Transaction Reference" });
  assert.equal(duplicate.rejected, false);
  assert.equal(duplicate.notFound, false);
  for (const uncertain of [await failure(500, { status: false, message: "reference not found" }), await failure(502, null), await failure(400, null)]) {
    assert.equal(uncertain.rejected, undefined);
    assert.equal(uncertain.notFound, undefined);
  }
});

test("live verification and refund lookup reject test or missing domains", async () => {
  const reference = "DEV-" + "a".repeat(64);
  for (const domain of ["test", undefined, "live"]) {
    const gateway = createPaystackGateway({ secretKey: "sk_live_example", fetchImpl: async () => ({ok: true, json: async () => ({status: true, data: {reference, id: 7, domain, status: "success", amount: 1000, currency: "GHS"}})}) });
    if (domain === "live") { assert.equal((await gateway.verify(reference)).status, "success"); assert.equal((await gateway.fetchRefund(7)).id, 7); }
    else { await assert.rejects(gateway.verify(reference), /environment mismatch/i); await assert.rejects(gateway.fetchRefund(7), /identity mismatch/i); }
  }
});

test("verification reports Paystack's fee in pesewas, or null when Paystack gives none", async () => {
  const reference = "DEV-" + "b".repeat(64);
  const verifyWith = async (extra) => createPaystackGateway({ secretKey: "sk_test_example", fetchImpl: async () => ({
    ok: true, json: async () => ({ status: true, data: { reference, domain: "test", status: "success", amount: 15000, currency: "GHS", paid_at: "2026-12-25T00:00:00Z", ...extra } }),
  }) }).verify(reference);
  assert.equal((await verifyWith({ fees: 293 })).feesPesewas, 293);
  assert.equal((await verifyWith({})).feesPesewas, null);
  assert.equal((await verifyWith({ fees: "293" })).feesPesewas, null);
});
