import { createHmac, timingSafeEqual } from "node:crypto";

const environments = ["development", "test", "staging", "production"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// v1 links were bound to one revision and expiry, so an amendment broke them.
// v2 links are bound to the share generation and recipient only; the current
// revision and expiry are read from the share row on every request. v2
// verified-recipient proofs carry their own expiry for the session cookie.
const tokenPattern = /^v1\.([0-9a-f-]{36})\.([0-9]{10})\.([A-Za-z0-9_-]{43})$/;
const linkV2Pattern = /^v2\.([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/;
const proofV2Pattern = /^v2\.([0-9a-f-]{36})\.([0-9]{10})\.([A-Za-z0-9_-]{43})$/;
const ttlMs = 7 * 24 * 60 * 60 * 1000;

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
  // A v2 share is valid while it is unrevoked and unexpired in this
  // environment; revision and participant may change with each amendment.
  function current(share) {
    const expires = new Date(share?.expires_at).getTime();
    if (!share || share.environment !== environment || share.revoked_at || ![share.id,share.organisation_id,share.plan_id].every(value => uuid.test(value || "")) ||
        !Number.isSafeInteger(share.generation) || share.generation < 1 || typeof share.recipient_email !== "string" || !Number.isFinite(expires)) return null;
    const seconds = Math.floor(expires / 1000);
    return seconds > Math.floor(clock()/1000) ? seconds : null;
  }
  function signatureV2(share, purpose, expires) {
    return createHmac("sha256", key).update(JSON.stringify(["twe-proposal-v2",purpose,environment,share.organisation_id,share.plan_id,share.id,share.generation,share.recipient_email,expires])).digest("base64url");
  }
  function equal(actual, expected) {
    const a = Buffer.from(actual), b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a,b);
  }
  function verifyV2Link(share, token) {
    const match = linkV2Pattern.exec(token);
    return Boolean(match && current(share) && match[1] === share.id && equal(match[2],signatureV2(share,"link",null)));
  }
  function verifyV2Proof(share, token) {
    const match = proofV2Pattern.exec(token);
    if (!match || !current(share) || match[1] !== share.id) return false;
    const expires = Number(match[2]);
    return expires > Math.floor(clock()/1000) && equal(match[3],signatureV2(share,"verified-recipient",expires));
  }
  function verify(share, token, purpose) {
    const match = typeof token === "string" && tokenPattern.exec(token);
    const shareExpiry = expiry(share);
    if (!match || !shareExpiry || match[1] !== share.id || !uuid.test(match[1])) return false;
    const expires = Number(match[2]), now = Math.floor(clock()/1000);
    if (expires <= now || expires !== shareExpiry) return false;
    const actual = Buffer.from(match[3]), expected = Buffer.from(signature(share,purpose,expires));
    return actual.length === expected.length && timingSafeEqual(actual,expected);
  }
  // The share itself must still be current; the token only has to be one this
  // service signed for the same share, recipient and an earlier revision.
  function verifyEarlierLink(share, token, earlier) {
    const match = typeof token === "string" && tokenPattern.exec(token);
    if (!match || !current(share) || match[1] !== share.id) return false;
    return earlier.some(item => uuid.test(item.revision_id || "") && uuid.test(item.participant_id || "") &&
      equal(match[3],signature({...share,revision_id:item.revision_id,participant_id:item.participant_id},"link",Number(match[2]))));
  }
  return Object.freeze({
    isLegacyLink: token => typeof token === "string" && token.startsWith("v1."),
    verifyEarlierLink,
    shareId(token) {
      const match = typeof token === "string" && (tokenPattern.exec(token) || linkV2Pattern.exec(token) || proofV2Pattern.exec(token));
      return match && uuid.test(match[1]) ? match[1] : null;
    },
    issueLink(share) {
      if (!current(share)) throw new Error("Proposal link is unavailable.");
      return ["v2",share.id,signatureV2(share,"link",null)].join(".");
    },
    verifyLink(share,token) {
      if (typeof token !== "string") return false;
      return token.startsWith("v1.") ? verify(share,token,"link") : verifyV2Link(share,token);
    },
    // Only a server-side recipient-verification service may call this after
    // independently proving mailbox possession. Never expose it as a route.
    issueVerifiedRecipient(share) {
      const expires = current(share);
      if (!expires) throw new Error("Proposal verification is unavailable.");
      return ["v2",share.id,expires,signatureV2(share,"verified-recipient",expires)].join(".");
    },
    verifyRecipient(share,token) {
      if (typeof token !== "string") return false;
      return token.startsWith("v1.") ? verify(share,token,"verified-recipient") : verifyV2Proof(share,token);
    },
  });
}
