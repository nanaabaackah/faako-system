import { z } from "zod";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { profileDto } from "./profile.js";

export class PostgresAuthStore {
  constructor(pool, organisationId) { this.pool = pool; this.organisationId = organisationId; }

  async saveFlow(hash, flow) {
    await transaction(this.pool, async (client) => {
      await client.query("DELETE FROM twe.auth_flows WHERE expires_at <= now()");
      await client.query("INSERT INTO twe.auth_flows (token_hash, state, nonce, verifier, expires_at, remember_me) VALUES ($1, $2, $3, $4, now() + interval '5 minutes', $5)", [hash, flow.state, flow.nonce, flow.verifier, flow.remember_me === true]);
    });
  }

  async consumeFlow(hash) {
    const { rows } = await this.pool.query("DELETE FROM twe.auth_flows WHERE token_hash = $1 AND expires_at > now() RETURNING state, nonce, verifier, remember_me", [hash]);
    return rows[0];
  }

  async createSession(identity, tokenHash, csrfHash, requestId) {
    return transaction(this.pool, async (client) => {
      const { rows } = await client.query("SELECT id, role FROM twe.staff_users WHERE organisation_id = $1 AND issuer = $2 AND subject = $3 AND active = true AND access_audience IS NOT DISTINCT FROM $4 FOR UPDATE", [this.organisationId, identity.issuer, identity.subject, identity.audience || null]);
      const user = rows[0];
      if (!user) return null;
      // The Access verifier supplies a signature-checked application identity.
      // Never accept notification addresses from profile edits or request bodies.
      if (identity.assertionHash && identity.audience && z.string().email().max(254).safeParse(identity.email).success) {
        await client.query("UPDATE twe.staff_users SET notification_email=$3 WHERE organisation_id=$1 AND id=$2 AND notification_email IS DISTINCT FROM $3", [this.organisationId,user.id,identity.email]);
      }
      await client.query("INSERT INTO twe.staff_sessions (token_hash, organisation_id, user_id, csrf_hash, expires_at, access_assertion_hash) VALUES ($1, $2, $3, $4, LEAST(now() + CASE WHEN $6::text IS NOT NULL THEN interval '12 hours' ELSE interval '1 hour' END, COALESCE($5::timestamptz, now() + interval '1 hour')), $6)", [tokenHash, this.organisationId, user.id, csrfHash, identity.expiresAt || null, identity.assertionHash || null]);
      await this.audit(client, user.id, "auth.login", requestId);
      return user;
    });
  }

  async getSession(hash) {
    const { rows } = await this.pool.query(`SELECT s.user_id AS id, s.csrf_hash, u.role, s.expires_at,
      u.issuer, u.subject, u.access_audience, s.access_assertion_hash,
      p.staff_reference,p.first_name,p.last_name,p.preferred_name,p.telephone,p.appearance,p.updated_at,p.photo_updated_at,
      (p.photo_webp IS NOT NULL) AS has_photo
      FROM twe.staff_sessions s JOIN twe.staff_users u ON u.id = s.user_id AND u.organisation_id = s.organisation_id
      LEFT JOIN twe.staff_profiles p ON p.organisation_id=u.organisation_id AND p.user_id=u.id
      WHERE s.token_hash = $1 AND s.organisation_id = $2 AND s.expires_at > now()
        AND s.revoked_at IS NULL AND u.active = true`, [hash, this.organisationId]);
    return rows[0];
  }

  async profile(userId, email = "") {
    const { rows } = await this.pool.query(`SELECT user_id,staff_reference,first_name,last_name,preferred_name,telephone,appearance,updated_at,photo_updated_at,
      (photo_webp IS NOT NULL) AS has_photo FROM twe.staff_profiles WHERE organisation_id=$1 AND user_id=$2`, [this.organisationId, userId]);
    return profileDto(rows[0], email);
  }

  async updateProfile(userId, input, requestId, email = "") {
    return transaction(this.pool, async client => {
      const { rows } = await client.query(`INSERT INTO twe.staff_profiles
        (organisation_id,user_id,staff_reference,first_name,last_name,preferred_name,telephone,appearance)
        VALUES($1,$2::uuid,'STAFF-' || upper(substr(replace($2::uuid::text,'-',''),1,12)),$3,$4,$5,$6,$7)
        ON CONFLICT (organisation_id,user_id) DO UPDATE SET first_name=$3,last_name=$4,preferred_name=$5,telephone=$6,appearance=$7,updated_at=now()
        RETURNING user_id,staff_reference,first_name,last_name,preferred_name,telephone,appearance,updated_at,photo_updated_at,(photo_webp IS NOT NULL) AS has_photo`,
      [this.organisationId,userId,input.firstName,input.lastName,input.preferredName,input.telephone,input.appearance]);
      await this.audit(client,userId,"staff.profile_updated",requestId);
      return profileDto(rows[0],email);
    });
  }

  async updateProfilePhoto(userId, bytes, requestId, email = "") {
    return transaction(this.pool, async client => {
      const { rows } = await client.query(`INSERT INTO twe.staff_profiles (organisation_id,user_id,staff_reference,photo_webp,photo_updated_at)
        VALUES($1,$2::uuid,'STAFF-' || upper(substr(replace($2::uuid::text,'-',''),1,12)),$3,now())
        ON CONFLICT (organisation_id,user_id) DO UPDATE SET photo_webp=$3,photo_updated_at=now(),updated_at=now()
        RETURNING user_id,staff_reference,first_name,last_name,preferred_name,telephone,appearance,updated_at,photo_updated_at,(photo_webp IS NOT NULL) AS has_photo`,[this.organisationId,userId,bytes]);
      await this.audit(client,userId,"staff.profile_photo_updated",requestId);
      return profileDto(rows[0],email);
    });
  }

  async removeProfilePhoto(userId, requestId, email = "") {
    return transaction(this.pool, async client => {
      const { rows } = await client.query(`UPDATE twe.staff_profiles SET photo_webp=NULL,photo_updated_at=now(),updated_at=now()
        WHERE organisation_id=$1 AND user_id=$2 RETURNING user_id,staff_reference,first_name,last_name,preferred_name,telephone,appearance,updated_at,photo_updated_at,false AS has_photo`,[this.organisationId,userId]);
      await this.audit(client,userId,"staff.profile_photo_removed",requestId);
      return profileDto(rows[0],email);
    });
  }

  async profilePhoto(userId) {
    const { rows } = await this.pool.query("SELECT photo_webp FROM twe.staff_profiles WHERE organisation_id=$1 AND user_id=$2",[this.organisationId,userId]);
    return rows[0]?.photo_webp || null;
  }

  async revoke(hash, requestId) {
    await transaction(this.pool, async (client) => {
      const { rows } = await client.query("UPDATE twe.staff_sessions SET revoked_at = now() WHERE token_hash = $1 AND organisation_id = $2 AND revoked_at IS NULL RETURNING user_id", [hash, this.organisationId]);
      if (rows[0]) await this.audit(client, rows[0].user_id, "auth.logout", requestId);
    });
  }

  async revokeAll(userId, requestId) {
    await transaction(this.pool, async (client) => {
      await client.query("UPDATE twe.staff_sessions SET revoked_at = now() WHERE user_id = $1 AND organisation_id = $2 AND revoked_at IS NULL", [userId, this.organisationId]);
      await this.audit(client, userId, "auth.sessions_revoked", requestId);
    });
  }

  async recordDenied(requestId) {
    await this.audit(this.pool, null, "auth.denied", requestId);
  }

  async audit(client, actorId, action, requestId) {
    await appendAudit(client, { organisationId: this.organisationId, actorId, action, requestId });
  }
}
