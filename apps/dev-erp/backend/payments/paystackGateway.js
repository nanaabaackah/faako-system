import crypto from "node:crypto";

const PAYSTACK_ORIGIN = "https://api.paystack.co";
const REFERENCE_PATTERN = /^[A-Za-z0-9.=-]{8,120}$/;

export class PaystackGatewayError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = "PaystackGatewayError";
    this.status = status;
  }
}

export const verifyPaystackSignature = (rawBody, signature, secret) => {
  if (!Buffer.isBuffer(rawBody) || !secret || typeof signature !== "string" || !/^[a-f0-9]{128}$/i.test(signature)) return false;
  const expected = crypto.createHmac("sha512", secret).update(rawBody).digest();
  const supplied = Buffer.from(signature, "hex");
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
};

// Paystack's current webhook signing secret uses a timestamped signature. Keep
// the legacy X-Paystack-Signature verifier above for integrations that have not
// yet enabled the new header, but never downgrade when the new header is sent.
export const verifyPaystackWebhookSigningSecret = (
  rawBody,
  header,
  secret,
  nowSeconds = Math.floor(Date.now() / 1000),
) => {
  if (!Buffer.isBuffer(rawBody) || typeof header !== "string" || !/^whsec_[A-Za-z0-9]+$/.test(secret || "")) return false;
  let timestamp = null;
  const signatures = [];
  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === "t") {
      if (timestamp !== null || !/^\d+$/.test(value)) return false;
      timestamp = Number(value);
    } else if (key === "v1") {
      const signatureSeparator = value.indexOf(":");
      if (signatureSeparator > 0) signatures.push(value.slice(signatureSeparator + 1));
    }
  }
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > 300 || !signatures.length) return false;
  const expected = crypto.createHmac("sha512", secret).update(`${timestamp}.`).update(rawBody).digest();
  return signatures.some((signature) => {
    if (!/^[a-f0-9]{128}$/.test(signature)) return false;
    const supplied = Buffer.from(signature, "hex");
    return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  });
};

export const verifyPaystackWebhook = ({ rawBody, signingHeader, legacyHeader, webhookSecret, secretKey, nowSeconds }) => (
  signingHeader
    ? verifyPaystackWebhookSigningSecret(rawBody, signingHeader, webhookSecret, nowSeconds)
    : verifyPaystackSignature(rawBody, legacyHeader, secretKey)
);

export const parseGhsPesewas = (amount) => {
  const text = String(amount ?? "").trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text)) throw new PaystackGatewayError("Invalid GHS amount", 400);
  const [whole, fraction = ""] = text.split(".");
  const pesewas = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (pesewas < 100n || pesewas > 99999999999999n) throw new PaystackGatewayError("Payment amount is outside supported limits", 400);
  return Number(pesewas);
};

export const createPaystackGateway = ({ secretKey, fetchImpl = fetch, timeoutMs = 10000 }) => {
  if (!secretKey || typeof secretKey !== "string") throw new PaystackGatewayError("Paystack server configuration missing", 503);
  const expectedDomain = secretKey.startsWith("sk_live_") ? "live" : "test";
  const request = async (path, options = {}) => {
    const response = await fetchImpl(new URL(path, PAYSTACK_ORIGIN), {
      ...options,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.status !== true) {
      const error = new PaystackGatewayError("Paystack request failed", 502);
      // Only an explicit 4xx refusal is definitive: no transaction was created.
      // Timeouts, network failures and 5xx responses remain uncertain. A
      // duplicate reference means a transaction may already exist.
      if (response.status >= 400 && response.status < 500 && payload?.status === false) {
        const message = typeof payload.message === "string" ? payload.message : "";
        error.notFound = payload.code === "transaction_not_found" || /reference not found/i.test(message);
        error.rejected = !/duplicate/i.test(message);
      }
      throw error;
    }
    if (!payload.data || typeof payload.data !== "object" || Array.isArray(payload.data)) throw new PaystackGatewayError("Invalid Paystack response");
    return payload.data;
  };
  return {
    async initialize({ reference, amountPesewas, email, callbackUrl, metadata = {} }) {
      if (!REFERENCE_PATTERN.test(reference) || !Number.isSafeInteger(amountPesewas) || amountPesewas < 100) throw new PaystackGatewayError("Invalid payment request", 400);
      if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new PaystackGatewayError("Valid customer email required", 400);
      const callback = new URL(callbackUrl);
      if (callback.protocol !== "https:") throw new PaystackGatewayError("HTTPS callback required", 400);
      const data = await request("/transaction/initialize", { method: "POST", body: JSON.stringify({ reference, amount: String(amountPesewas), email, currency: "GHS", callback_url: callback.toString(), metadata }) });
      const checkout = new URL(data.authorization_url);
      if (checkout.protocol !== "https:" || checkout.hostname !== "checkout.paystack.com" || checkout.username || checkout.password || checkout.port) throw new PaystackGatewayError("Untrusted checkout URL");
      if (data.reference !== reference) throw new PaystackGatewayError("Paystack reference mismatch");
      return { reference, authorizationUrl: checkout.toString(), accessCode: data.access_code };
    },
    async fetchRefund(id) {
      if (!Number.isSafeInteger(id) || id < 1) throw new PaystackGatewayError("Invalid refund ID", 400);
      const data = await request("/refund/" + id);
      if (data.id !== id || (data.domain !== expectedDomain)) throw new PaystackGatewayError("Paystack refund identity mismatch", 409);
      return {
        id: data.id, transactionId: data.transaction, amountPesewas: data.amount,
        currency: data.currency, status: data.status, processedAt: data.refunded_at || null,
      };
    },
    async verify(reference) {
      if (!REFERENCE_PATTERN.test(reference)) throw new PaystackGatewayError("Invalid payment reference", 400);
      const data = await request(`/transaction/verify/${encodeURIComponent(reference)}`);
      if (data.reference !== reference) throw new PaystackGatewayError("Paystack reference mismatch");
      if (data.domain !== expectedDomain) throw new PaystackGatewayError("Paystack environment mismatch");
      return { reference, transactionId: data.id, status: data.status, amountPesewas: data.amount, currency: data.currency, paidAt: data.paid_at || null, feesPesewas: Number.isSafeInteger(data.fees) ? data.fees : null };
    },
  };
};
