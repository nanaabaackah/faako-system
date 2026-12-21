import { Buffer } from "node:buffer";
import crypto from "node:crypto";

const digest = (value) => crypto.createHash("sha256").update(Buffer.from(String(value))).digest();

/** Compares without revealing, through timing, how much of the secret matched. */
export const webhookSecretMatches = (supplied, expected) =>
  Boolean(supplied && expected) && crypto.timingSafeEqual(digest(supplied), digest(expected));

/**
 * Reads the secret from the Authorization header or a named header. Set
 * `allowQuery` only for senders that cannot set headers: web addresses end up
 * in proxy logs.
 */
export const readWebhookSecret = (req, headerNames, { allowQuery = false } = {}) => {
  const bearer = String(req.headers?.authorization || "").trim().match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) return bearer.trim();
  for (const name of headerNames) {
    const value = String(req.headers?.[name] || "").trim();
    if (value) return value;
  }
  return allowQuery && typeof req.query?.secret === "string" ? req.query.secret.trim() : "";
};
