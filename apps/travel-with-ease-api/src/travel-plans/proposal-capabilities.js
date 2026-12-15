import { createHmac, timingSafeEqual } from "node:crypto";

const environments = ["development", "test", "staging", "production"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const tokenPattern = /^v1\.([0-9a-f-]{36})\.([0-9]{10})\.([A-Za-z0-9_-]{43})$/;
const ttlMs = 7 * 24 * 60 * 60 * 1000;
const verificationTtlMs = 15 * 60 * 1000;

function readKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw new Error("Proposal sharing requires an independent 32-byte base64url secret.");
  const key = Buffer.from(value, "base64url");
  if (key.length !== 32 || key.toString("base64url") !== value) throw new Error("Invalid proposal sharing secret.");
  return key;
}
export function readProposalLinkConfig(env = process.env) {
  if (env.TWE_PROPOSAL_SHARING_ENABLED !== "true") return null;
  const environment = env.APP_ENV || "development";
  if (!environments.includes(environment)) throw new Error("Invalid proposal sharing environment.");
  const key = readKey(env.TWE_PROPOSAL_SHARING_SECRET);
  for (const existing of [env.TWE_ENQUIRY_CONTINUATION_SECRET, env.TWE_INVITATION_DELIVERY_SECRET]) {
    if (existing && Buffer.from(existing, "base64url").equals(key)) throw new Error("Proposal sharing requires a distinct secret.");
  }
  return Object.freeze({ environment, key });
}

export function createProposalCapabilities(config, clock = Date.now) {
  if (!environments.includes(config?.environment) || !Buffer.isBuffer(config?.key) || config.key.length !== 32) throw new Error("Invalid proposal capability configuration.");
  const { environment, key } = config;
  function expiry(share) {
    const created = new Date(share.created_at).getTime(), expires = new Date(share.expires_at).getTime();
    if (share.environment !== environment || ![share.id,share.organisation_id,share.plan_id,share.revision_id,share.participant_id].every(value => uuid.test(value || "")) ||
        !Number.isSafeInteger(share.generation) || share.generation < 1 || !Number.isFinite(created) || !Number.isFinite(expires) ||
        expires <= created || expires - created > ttlMs || share.revoked_at) return null;
    return Math.floor(expires / 1000);
  }
  function signature(share, purpose, expires) {
    return createHmac("sha256", key).update(JSON.stringify(["twe-proposal-v1",purpose,environment,share.organisation_id,share.plan_id,share.revision_id,share.participant_id,share.id,share.generation,share.recipient_email,expires])).digest("base64url");
  }
  function issue(share, purpose, expires) {
    return ["v1",share.id,expires,signature(share,purpose,expires)].join(".");
  }
  function verify(share, token, purpose) {
    const match = typeof token === "string" && tokenPattern.exec(token);
    const shareExpiry = expiry(share);
    if (!match || !shareExpiry || match[1] !== share.id || !uuid.test(match[1])) return false;
    const expires = Number(match[2]), now = Math.floor(clock()/1000);
    if (expires <= now || expires > shareExpiry || (purpose === "link" && expires !== shareExpiry) ||
        (purpose === "verified-recipient" && expires > now + verificationTtlMs/1000)) return false;
    const actual = Buffer.from(match[3]), expected = Buffer.from(signature(share,purpose,expires));
    return actual.length === expected.length && timingSafeEqual(actual,expected);
  }
  return Object.freeze({
    shareId(token) {
      const match = typeof token === "string" && tokenPattern.exec(token);
      return match && uuid.test(match[1]) ? match[1] : null;
    },
    issueLink(share) {
      const expires = expiry(share);
      if (!expires || expires <= Math.floor(clock()/1000)) throw new Error("Proposal link is unavailable.");
      return issue(share,"link",expires);
    },
    verifyLink(share,token) { return verify(share,token,"link"); },
    // Only a server-side recipient-verification service may call this after
    // independently proving mailbox possession. Never expose it as a route.
    issueVerifiedRecipient(share) {
      const expires = Math.min(expiry(share) || 0, Math.floor((clock()+verificationTtlMs)/1000));
      if (expires <= Math.floor(clock()/1000)) throw new Error("Proposal verification is unavailable.");
      return issue(share,"verified-recipient",expires);
    },
    verifyRecipient(share,token) { return verify(share,token,"verified-recipient"); },
  });
}
