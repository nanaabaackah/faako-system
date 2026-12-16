import { createHmac, timingSafeEqual } from "node:crypto";
import { travelPackExpiresAt } from "./pack-access-policy.js";

const pattern = /^p1\.([0-9a-f-]{36})\.([0-9]{10,12})\.([A-Za-z0-9_-]{43})$/;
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
  function issue(share,purpose) {
    const expires = expiry(share);
    if (!expires || expires <= Math.floor(clock()/1000)) throw new Error("Travel pack link is unavailable.");
    return ["p1",share.id,expires,signature(share,purpose,expires)].join(".");
  }
  function verify(share,token,purpose) {
    const match = typeof token === "string" && pattern.exec(token), expires = expiry(share);
    if (!match || !expires || match[1] !== share.id || Number(match[2]) !== expires || expires <= Math.floor(clock()/1000)) return false;
    const actual = Buffer.from(match[3]), expected = Buffer.from(signature(share,purpose,expires));
    return actual.length === expected.length && timingSafeEqual(actual,expected);
  }
  return Object.freeze({
    shareId(token) { const match = typeof token === "string" && pattern.exec(token); return match && uuid.test(match[1]) ? match[1] : null; },
    issueLink: share => issue(share,"link"),
    verifyLink: (share,token) => verify(share,token,"link"),
    issueVerifiedRecipient: share => issue(share,"verified-recipient"),
    verifyRecipient: (share,token) => verify(share,token,"verified-recipient"),
  });
}
