import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { createPaystackGateway, parseGhsPesewas, verifyPaystackSignature } from "./paystackGateway.js";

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
