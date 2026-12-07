import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { transaction, verifyDatabaseIdentity } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { ContentError } from "../content/schema.js";
import { profileSchema, staffReference } from "../auth/profile.js";

const approved = Object.freeze({
  "dev.nanaabaackah@gmail.com": "platform_admin",
  "nana@travelwitheasegh.com": "owner",
});
const roleFor = identity => typeof identity?.email === "string" && Object.hasOwn(approved, identity.email.toLowerCase()) ? approved[identity.email.toLowerCase()] : null;
const deny = () => { throw new ContentError(403, "permission_error", "Account promotion is not available for this identity or release."); };
const scopeSchema = z.object({
  organisationId: z.string().uuid(),
  issuer: z.string().regex(/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/),
  audience: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const configSchema = z.object({
  source: scopeSchema,
  target: scopeSchema,
  expiresAt: z.string().datetime(),
  approvalReference: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{2,119}$/),
}).strict().refine(c => c.source.audience !== c.target.audience);
const photoSchema = z.string().max(699052).regex(/^[A-Za-z0-9+/]*={0,2}$/).nullable();
const payloadSchema = z.object({
  format: z.literal("twe-account-promotion-v1"),
  config: configSchema,
  id: z.string().uuid(),
  email: z.string().email(),
  role: z.enum(["platform_admin", "owner"]),
  profile: z.object({
    firstName: z.string(), lastName: z.string(), preferredName: z.string(),
    telephone: z.string(), appearance: z.enum(["light", "dark", "system"]),
  }).strict(),
  photo: photoSchema,
}).strict();
export const accountBundleSchema = z.object({
  payload: z.string().min(1).max(720000),
  signature: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

function active(config, now = Date.now()) {
  const expiry = Date.parse(config?.expiresAt || "");
  return Number.isFinite(expiry) && expiry > now && expiry <= now + 24 * 60 * 60_000;
}
// Diagnostics are fixed labels only. Never return configuration values or
// Zod issue messages (which may contain sensitive input).
export function accountPromotionConfigIssue(env) {
  const rawKey = env.TWE_ACCOUNT_PROMOTION_KEY || "";
  const rawConfig = env.TWE_ACCOUNT_PROMOTION_CONFIG || "";
  if (!rawKey && !rawConfig) return "not_configured";
  if (!/^[A-Za-z0-9_-]{43}$/.test(rawKey)) return "invalid_key";
  const key = Buffer.from(rawKey, "base64url");
  if (key.length !== 32 || key.toString("base64url") !== rawKey) return "invalid_key";
  let config;
  try { config = JSON.parse(rawConfig); } catch { return "invalid_json"; }
  if (!scopeSchema.safeParse(config?.source).success) return "invalid_source_scope";
  if (!scopeSchema.safeParse(config?.target).success) return "invalid_target_scope";
  if (config.source.audience === config.target.audience) return "same_audience";
  if (!configSchema.safeParse(config).success) return "invalid_authorization";
  return null;
}
export function readAccountPromotionConfig(env) {
  if (accountPromotionConfigIssue(env)) return null;
  return {
    key: Buffer.from(env.TWE_ACCOUNT_PROMOTION_KEY, "base64url"),
    config: configSchema.parse(JSON.parse(env.TWE_ACCOUNT_PROMOTION_CONFIG)),
  };
}
const sameScope = (scope, org, settings) => scope.organisationId === org && scope.issuer === settings.issuer && scope.audience === settings.audience;
const auditAction = role => "staff.bootstrap.account_promoted." + role;

export class AccountPromotion {
  constructor(pool, organisationId, settings, environment, authorization, configIssue = null) {
    Object.assign(this, { pool, organisationId, settings, environment, authorization, configIssue });
  }
  enabled(environment) {
    const config = this.authorization?.config;
    return this.environment === environment && active(config) &&
      sameScope(environment === "staging" ? config.source : config.target, this.organisationId, this.settings);
  }
  matches(identity) {
    return Boolean(identity?.subject && identity.issuer === this.settings.issuer && identity.audience === this.settings.audience && roleFor(identity));
  }
  canExport(actor, identity) {
    return this.enabled("staging") && this.matches(identity) && actor?.organisationId === this.organisationId && actor.role === roleFor(identity);
  }
  exportStatus(actor, identity) {
    const available = this.canExport(actor, identity);
    if (available) return { available };
    // Reveal operational hints only to the two already verified staging accounts
    // and only while migration has actually been configured.
    if (this.environment !== "staging" || !roleFor(identity) ||
        actor?.organisationId !== this.organisationId || actor.role !== roleFor(identity) ||
        this.configIssue === "not_configured") return { available: false };
    const reason = this.configIssue || (!this.authorization ? "invalid_authorization" :
      !active(this.authorization.config) ? "invalid_expiry" :
      !sameScope(this.authorization.config.source, this.organisationId, this.settings) ? "source_scope_mismatch" :
      !this.matches(identity) ? "identity_mismatch" : "invalid_authorization");
    return { available: false, reason };
  }
  canImport(identity) {
    return this.enabled("production") && this.matches(identity);
  }
  sign(payload) {
    return createHmac("sha256", this.authorization.key).update("twe-account-promotion-v1\n").update(payload).digest("hex");
  }
  async exportAccount(actor, identity, requestId) {
    if (!this.canExport(actor, identity)) deny();
    return transaction(this.pool, async client => {
      await verifyDatabaseIdentity(client, { environment: "staging", organisationId: this.organisationId });
      if (!this.canExport(actor, identity)) deny();
      const { rows: [row] } = await client.query(`SELECT u.id,u.role,p.first_name,p.last_name,p.preferred_name,p.telephone,p.appearance,p.photo_webp
        FROM twe.staff_users u LEFT JOIN twe.staff_profiles p ON p.organisation_id=u.organisation_id AND p.user_id=u.id
        WHERE u.organisation_id=$1 AND u.id=$2 AND u.issuer=$3 AND u.subject=$4 AND u.access_audience=$5 AND u.active=true FOR SHARE OF u`,
        [this.organisationId, actor.id, identity.issuer, identity.subject, identity.audience]);
      if (!row || row.role !== roleFor(identity)) deny();
      const payload = JSON.stringify(payloadSchema.parse({
        format: "twe-account-promotion-v1", config: this.authorization.config, id: row.id,
        email: identity.email.toLowerCase(), role: row.role,
        profile: { firstName: row.first_name || "", lastName: row.last_name || "", preferredName: row.preferred_name || "", telephone: row.telephone || "", appearance: row.appearance || "system" },
        photo: row.photo_webp ? row.photo_webp.toString("base64") : null,
      }));
      const bundle = accountBundleSchema.parse({ payload, signature: this.sign(payload) });
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "staff.bootstrap.account_exported", recordId: actor.id, requestId });
      return { bundle };
    });
  }
  verifyBundle(bundle, identity) {
    if (!this.canImport(identity)) deny();
    const parsed = accountBundleSchema.safeParse(bundle);
    if (!parsed.success) deny();
    const { payload, signature } = parsed.data;
    if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(this.sign(payload), "hex"))) deny();
    let data;
    try { data = payloadSchema.parse(JSON.parse(payload)); } catch { deny(); }
    if (JSON.stringify(data.config) !== JSON.stringify(this.authorization.config) ||
        data.email !== identity.email.toLowerCase() || data.role !== roleFor(identity)) deny();
    const profile = profileSchema.safeParse(data.profile);
    if (!profile.success) deny();
    const photo = data.photo ? Buffer.from(data.photo, "base64") : null;
    if (photo && (photo.length > 524288 || photo.toString("base64") !== data.photo || photo.subarray(0,4).toString() !== "RIFF" || photo.subarray(8,12).toString() !== "WEBP")) deny();
    return { ...data, profile: profile.data, photo };
  }
  async importAccount(bundle, identity, requestId) {
    const data = this.verifyBundle(bundle, identity);
    return transaction(this.pool, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('twe-invitations:' || $1, 0))", [this.organisationId]);
      await verifyDatabaseIdentity(client, { environment: "production", organisationId: this.organisationId });
      if (!this.canImport(identity)) deny();
      const { rows: prior } = await client.query(
        "SELECT 1 FROM twe.audit_records WHERE organisation_id=$1 AND action=$2", [this.organisationId, auditAction(data.role)]);
      if (prior.length) deny();
      const { rows: staff } = await client.query("SELECT id,role,active FROM twe.staff_users WHERE organisation_id=$1 FOR UPDATE", [this.organisationId]);
      if (data.role === "platform_admin") {
        if (staff.length) deny();
        const { rows: bootstrapped } = await client.query("SELECT 1 FROM twe.audit_records WHERE organisation_id=$1 AND action='staff.bootstrap.platform_admin'", [this.organisationId]);
        if (bootstrapped.length) deny();
      } else {
        if (staff.length !== 1 || staff[0].role !== "platform_admin" || !staff[0].active) deny();
        const { rows: admin } = await client.query("SELECT 1 FROM twe.audit_records WHERE organisation_id=$1 AND action=$2 AND record_id=$3", [this.organisationId, auditAction("platform_admin"), staff[0].id]);
        if (!admin.length) deny();
      }
      const { rows: conflicts } = await client.query("SELECT 1 FROM twe.staff_users WHERE id=$1 OR (issuer=$2 AND subject=$3)", [data.id, identity.issuer, identity.subject]);
      if (conflicts.length) deny();
      await client.query("INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,access_audience,role,active) VALUES($1,$2,$3,$4,$5,$6,true)",
        [data.id, this.organisationId, identity.issuer, identity.subject, identity.audience, data.role]);
      const p = data.profile;
      await client.query(`INSERT INTO twe.staff_profiles(organisation_id,user_id,staff_reference,first_name,last_name,preferred_name,telephone,appearance,photo_webp,photo_updated_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $9::bytea IS NULL THEN NULL ELSE now() END)`,
        [this.organisationId,data.id,staffReference(data.id),p.firstName,p.lastName,p.preferredName,p.telephone,p.appearance,data.photo]);
      await client.query("INSERT INTO twe.tutorial_progress(organisation_id,user_id) VALUES($1,$2)", [this.organisationId,data.id]);
      await appendAudit(client, { organisationId: this.organisationId, actorId: data.id, action: auditAction(data.role), recordId: data.id, requestId: this.authorization.config.approvalReference });
      if (data.role === "platform_admin") await appendAudit(client, { organisationId: this.organisationId, actorId: data.id, action: "staff.bootstrap.platform_admin", recordId: data.id, requestId });
      return { activated: true, role: data.role };
    });
  }
}
