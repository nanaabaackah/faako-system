import { createHmac, timingSafeEqual } from "node:crypto";

// A feedback link opens one traveller's feedback form for one trip and nothing
// else. It is bound to the request, its generation (a resend revokes earlier
// links), the recipient and the link expiry. Nothing secret is stored.
export const feedbackTokenPattern = /^f1\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([1-9][0-9]{0,4})\.([0-9]{10})\.([A-Za-z0-9_-]{43})$/;

export function requestIdFromToken(token) {
  return typeof token === "string" ? feedbackTokenPattern.exec(token)?.[1] || null : null;
}

export function createFeedbackCapabilities({ environment, key }, clock = Date.now) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("Invalid feedback capability configuration.");
  const sign = (request, expires) => createHmac("sha256", key)
    .update(JSON.stringify(["twe-feedback-v1", environment, request.organisation_id, request.id, request.generation, request.recipient_email, expires]))
    .digest("base64url");
  const expiry = request => {
    const value = new Date(request?.expires_at).getTime();
    return Number.isFinite(value) ? Math.floor(value / 1000) : null;
  };
  return Object.freeze({
    issue(request) {
      const expires = expiry(request);
      if (request.environment !== environment || !expires || !Number.isSafeInteger(request.generation)) throw new Error("Feedback link unavailable.");
      return ["f1", request.id, request.generation, expires, sign(request, expires)].join(".");
    },
    /** True only for the current, unexpired link of this exact request. */
    verify(request, token) {
      const match = feedbackTokenPattern.exec(typeof token === "string" ? token : "");
      const expires = expiry(request);
      if (!match || !request || request.environment !== environment || match[1] !== request.id) return false;
      if (Number(match[2]) !== request.generation || Number(match[3]) !== expires || expires <= Math.floor(clock() / 1000)) return false;
      const actual = Buffer.from(match[4]), expected = Buffer.from(sign(request, expires));
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    },
  });
}
