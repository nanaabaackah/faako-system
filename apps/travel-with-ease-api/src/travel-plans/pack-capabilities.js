import { createHmac, timingSafeEqual } from "node:crypto";
import { travelPackExpiresAt } from "./pack-access-policy.js";

// p1 tokens bind one revision; p2 links bind only the share generation and
// recipient so they survive amendments. p2 proofs carry a cookie expiry.
const pattern = /^p1\.([0-9a-f-]{36})\.([0-9]{10,12})\.([A-Za-z0-9_-]{43})$/;
const linkV2Pattern = /^p2\.([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/;
const proofV2Pattern = /^p2\.([0-9a-f-]{36})\.([0-9]{10,12})\.([A-Za-z0-9_-]{43})$/;
export const packTokenPattern = /^(?:p1\.[0-9a-f-]{36}\.[0-9]{10,12}|p2\.[0-9a-f-]{36}(?:\.[0-9]{10,12})?)\.[A-Za-z0-9_-]{43}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function createPackCapabilities(config, clock = Date.now) {
  if (!["development","test","staging","production"].includes(config?.environment) || !Buffer.isBuffer(config?.key) || config.key.length !== 32) throw new Error("Invalid pack capability configuration.");
  const { environment, key } = config;
  function expiry(share) {
    if (!share || share.environment !== environment || share.revoked_at || ![share.id,share.organisation_id,share.plan_id,share.revision_id].every(id => uuid.test(id || "")) || !Number.isSafeInteger(share.generation) || share.generation < 1 || typeof share.recipient_email !== "string") return null;
    const created = new Date(share.created_at).getTime(), expires = new Date(share.expires_at).getTime();
    try {
      if (!Number.isFinite(created) || !Number.isFinite(expires) || expires <= created || Date.parse(travelPackExpiresAt(share.trip_end_date)) !== expires) return null;
    } catch { return null; }
    return Math.floor(expires / 1000);
  }
  function signature(share, purpose, expires) {
    return createHmac("sha256", key).update(JSON.stringify(["twe-pack-v1",purpose,environment,share.organisation_id,share.plan_id,share.revision_id,share.id,share.generation,share.recipient_email,share.trip_end_date,expires])).digest("base64url");
  }
  function signatureV2(share, purpose, expires) {
    return createHmac("sha256", key).update(JSON.stringify(["twe-pack-v2",purpose,environment,share.organisation_id,share.plan_id,share.id,share.generation,share.recipient_email,expires])).digest("base64url");
  }
  function current(share) {
    const expires = expiry(share);
    return expires && expires > Math.floor(clock()/1000) ? expires : null;
  }
  function equal(actual, expected) {
    const a = Buffer.from(actual), b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a,b);
  }
  function verifyV2(share,token,purpose) {
    if (!current(share)) return false;
    if (purpose === "link") {
      const match = linkV2Pattern.exec(token);
      return Boolean(match && match[1] === share.id && equal(match[2],signatureV2(share,purpose,null)));
    }
    const match = proofV2Pattern.exec(token), expires = match && Number(match[2]);
    return Boolean(match && match[1] === share.id && expires > Math.floor(clock()/1000) && equal(match[3],signatureV2(share,purpose,expires)));
  }
  function verify(share,token,purpose) {
    const match = typeof token === "string" && pattern.exec(token), expires = expiry(share);
    if (!match || !expires || match[1] !== share.id || Number(match[2]) !== expires || expires <= Math.floor(clock()/1000)) return false;
    const actual = Buffer.from(match[3]), expected = Buffer.from(signature(share,purpose,expires));
    return actual.length === expected.length && timingSafeEqual(actual,expected);
  }
  function issueV2(share,purpose) {
    const expires = current(share);
    if (!expires) throw new Error("Travel pack link is unavailable.");
    return purpose === "link" ? ["p2",share.id,signatureV2(share,purpose,null)].join(".") : ["p2",share.id,expires,signatureV2(share,purpose,expires)].join(".");
  }
  // The share itself must still be current; the token only has to be one this
  // service signed for the same share, recipient and an earlier revision.
  function verifyEarlierLink(share,token,earlier) {
    const match = typeof token === "string" && pattern.exec(token);
    if (!match || !current(share) || match[1] !== share.id) return false;
    return earlier.some(item => uuid.test(item.revision_id || "") && typeof item.trip_end_date === "string" &&
      equal(match[3],signature({...share,revision_id:item.revision_id,trip_end_date:item.trip_end_date},"link",Number(match[2]))));
  }
  const check = (share,token,purpose) => typeof token === "string" && (token.startsWith("p1.") ? verify(share,token,purpose) : verifyV2(share,token,purpose));
  return Object.freeze({
    shareId(token) {
      const match = typeof token === "string" && (pattern.exec(token) || linkV2Pattern.exec(token) || proofV2Pattern.exec(token));
      return match && uuid.test(match[1]) ? match[1] : null;
    },
    isLegacyLink: token => typeof token === "string" && token.startsWith("p1."),
    verifyEarlierLink,
    issueLink: share => issueV2(share,"link"),
    verifyLink: (share,token) => check(share,token,"link"),
    issueVerifiedRecipient: share => issueV2(share,"verified-recipient"),
    verifyRecipient: (share,token) => check(share,token,"verified-recipient"),
  });
}
