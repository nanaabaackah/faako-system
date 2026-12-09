import { createHash, randomBytes, randomUUID } from "node:crypto";
import { transaction, verifyDatabaseIdentity } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { ContentError } from "../content/schema.js";
import { invitationEmailCode } from "./invitation-email.js";

const digest = (value) => createHash("sha256").update(value).digest("hex");
// The signed Cloudflare Access email claim is authoritative only after the
// assertion has passed issuer/audience/signature verification in auth/routes.
const normalisedEmail = (value) =>
  typeof value === "string" &&
  value.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
    ? value.trim().toLowerCase()
    : null;
const invitationMatchesIdentity = (invite, identity) =>
  invite.invited_email
    ? normalisedEmail(identity.email) === invite.invited_email
    : invite.subject === identity.subject;
const deny = () => {
  throw new ContentError(
    403,
    "permission_error",
    "This activation or invitation is not available. Ask the workspace owner or installer to review your access.",
  );
};
export class Invitations {
  constructor(
    pool,
    organisationId,
    settings,
    environment,
    installerSubject = "",
    deliveryConfig = null,
    initialSuperadmin = null,
    accountPromotion = null,
  ) {
    if (
      typeof installerSubject !== "string" ||
      installerSubject.length > 255 ||
      installerSubject !== installerSubject.trim()
    )
      throw new Error(
        "TWE_SETUP_OPERATOR_SUBJECT must be an exact verified subject or empty.",
      );
    Object.assign(this, {
      pool,
      organisationId,
      settings,
      environment,
      installerSubject,
      deliveryConfig,
      initialSuperadmin,
      accountPromotion,
    });
  }
  matches(identity) {
    return (
      identity.issuer === this.settings.issuer &&
      identity.audience === this.settings.audience
    );
  }
  installer(identity) {
    return (
      this.matches(identity) &&
      Boolean(this.installerSubject) &&
      identity.subject === this.installerSubject
    );
  }
  lock(client) {
    // Same lock as the reviewed bootstrap fallback. Does not grant the runtime
    // role UPDATE authority on the organisation registry.
    return client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('twe-invitations:' || $1, 0))",
      [this.organisationId],
    );
  }
  async ownerExists(client) {
    return (
      (
        await client.query(
          "SELECT 1 FROM twe.staff_users WHERE organisation_id=$1 AND role='owner'",
          [this.organisationId],
        )
      ).rowCount > 0
    );
  }
  // No normal invitation can grant platform_admin. This one-time initial
  // activation requires a separately reviewed, expiring operator authorization.
  superadminAuthorized(identity, now = Date.now()) {
    const setup = this.initialSuperadmin;
    const expires = Date.parse(setup?.expiresAt || "");
    return this.environment === "production" &&
      Boolean(identity) && this.matches(identity) &&
      typeof setup?.subject === "string" && setup.subject.length > 0 &&
      setup.subject.length <= 255 && identity.subject === setup.subject &&
      normalisedEmail(identity.email) === "dev.nanaabaackah@gmail.com" &&
      /^[A-Za-z0-9][A-Za-z0-9._/-]{2,119}$/.test(setup.approvalReference || "") &&
      Number.isFinite(expires) && expires > now && expires <= now + 60 * 60_000;
  }
  async initialSetupUnused(client) {
    const { rows } = await client.query(
      "SELECT EXISTS (SELECT 1 FROM twe.staff_users WHERE organisation_id=$1) OR EXISTS (SELECT 1 FROM twe.audit_records WHERE organisation_id=$1 AND action='staff.bootstrap.platform_admin') AS used",
      [this.organisationId],
    );
    return rows[0]?.used === false;
  }
  async activateInitialSuperadmin(identity, requestId) {
    if (!this.superadminAuthorized(identity)) deny();
    await this.limitAttempts(identity);
    return transaction(this.pool, async (client) => {
      await this.lock(client);
      await verifyDatabaseIdentity(client, {
        environment: this.environment, organisationId: this.organisationId,
      });
      if (!this.superadminAuthorized(identity) || !(await this.initialSetupUnused(client))) deny();
      const id = randomUUID();
      await client.query(
        "INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,access_audience,role,active) VALUES($1,$2,$3,$4,$5,'platform_admin',true)",
        [id, this.organisationId, identity.issuer, identity.subject, identity.audience],
      );
      await client.query(
        "INSERT INTO twe.tutorial_progress(organisation_id,user_id) VALUES($1,$2)",
        [this.organisationId, id],
      );
      await this.audit(client, id, "staff.bootstrap.platform_admin", id, this.initialSuperadmin.approvalReference);
      await this.audit(client, id, "staff.bootstrap.portal_confirmed", id, requestId);
      return { activated: true, role: "platform_admin" };
    });
  }
  async identityStatus(identity) {
    if (!this.matches(identity)) deny();
    const {
      rows: [user],
    } = await this.pool.query(
      "SELECT active,role FROM twe.staff_users WHERE organisation_id=$1 AND issuer=$2 AND subject=$3 AND access_audience=$4",
      [
        this.organisationId,
        identity.issuer,
        identity.subject,
        identity.audience,
      ],
    );
    const {
      rows: [org],
    } = await this.pool.query(
      "SELECT name FROM twe.organisations WHERE id=$1",
      [this.organisationId],
    );
    return {
      status: user
        ? user.active
          ? "active"
          : "disabled"
        : "invitation_required",
      subject: identity.subject,
      email: normalisedEmail(identity.email),
      organisation: org?.name,
      role: user?.role,
      canIssueOwner:
        this.installer(identity) && !(await this.ownerExists(this.pool)),
      canImportAccount: !user && Boolean(this.accountPromotion?.canImport(identity)),
      canActivateSuperadmin: !user && this.superadminAuthorized(identity) && await this.initialSetupUnused(this.pool),
    };
  }
  async checkOwner(client, actor, role = 'editor') {
    if (actor?.organisationId !== this.organisationId) deny();
    const { rows } = await client.query(
      "SELECT role FROM twe.staff_users WHERE organisation_id=$1 AND id=$2 AND role IN ('owner','platform_admin') AND active=true FOR SHARE",
      [this.organisationId, actor.id],
    );
    if (!rows.length || (role === 'owner' && rows[0].role !== 'platform_admin')) deny();
    return rows[0];
  }
  audit(client, actorId, action, recordId, requestId) {
    return appendAudit(client, {
      organisationId: this.organisationId,
      actorId,
      action,
      recordId,
      requestId,
    });
  }
  async issue({ actor, identity, subject, approvalReference, requestId, role: requestedRole = 'editor', sendEmail = false, recipientEmail = null }) {
    return transaction(this.pool, async (client) => {
      await this.lock(client);
      const role = actor ? requestedRole : "owner";
      if (!['owner','editor'].includes(role)) deny();
      if (sendEmail && (!actor || !this.deliveryConfig))
        throw new ContentError(503, "invitation_email_unavailable",
          "Automatic invitation emails are not configured.");
      const email = sendEmail ? normalisedEmail(recipientEmail) : null;
      if (sendEmail && !email)
        throw new ContentError(400, "invalid_invitation_email", "Enter a valid invitation email address.");
      const emailOnly = Boolean(sendEmail && !subject);
      if (emailOnly && approvalReference)
        throw new ContentError(400, "invalid_invitation_input", "Email invitations do not require an approval reference.");
      // No administrator-entered subject or reference is necessary for an
      // emailed staff invitation. Keep a deterministic, opaque subject for the
      // existing signed-code derivation, without inventing a Cloudflare sub.
      const boundSubject = emailOnly ? `email:${digest(email)}` : subject;
      if (typeof boundSubject !== "string" || !boundSubject || boundSubject.length > 255) deny();
      if (actor) await this.checkOwner(client, actor,role);
      else if (!this.installer(identity) || (await this.ownerExists(client)))
        deny();
      const existing = await client.query(
        "SELECT 1 FROM twe.staff_users WHERE organisation_id=$1 AND issuer=$2 AND subject=$3",
        [this.organisationId, this.settings.issuer, boundSubject],
      );
      if (existing.rowCount) deny();
      // Reissue revokes earlier invitations for the same bound identity/email;
      // the old code can no longer be redeemed, even after provider acceptance.
      await client.query(
        "UPDATE twe.staff_invitations SET revoked_at=now() WHERE organisation_id=$1 AND (subject=$2 OR ($3::text IS NOT NULL AND invited_email=$3)) AND accepted_at IS NULL AND revoked_at IS NULL",
        [this.organisationId, boundSubject, emailOnly ? email : null],
      );
      await client.query(
        "UPDATE twe.staff_invitation_deliveries SET status='cancelled',lease_token=NULL,lease_until=NULL,last_error='invitation_revoked' WHERE organisation_id=$1 AND invitation_id IN (SELECT id FROM twe.staff_invitations WHERE organisation_id=$1 AND (subject=$2 OR ($3::text IS NOT NULL AND invited_email=$3)) AND revoked_at IS NOT NULL) AND status IN ('pending','processing')",
        [this.organisationId, boundSubject, emailOnly ? email : null],
      );
      const id = randomUUID();
      const code = sendEmail
        ? invitationEmailCode(this.deliveryConfig, { id, organisationId: this.organisationId, environment: this.environment, subject: boundSubject })
        : randomBytes(32).toString("base64url");
      const expiresAt = new Date(
        Date.now() + (actor ? 24 : 1) * 3600000,
      ).toISOString();
      const issuerHash = digest(
        actor
          ? `staff:${actor.id}`
          : `${identity.issuer}\n${identity.subject}\n${identity.audience}`,
      );
      await client.query(
        "INSERT INTO twe.staff_invitations(id,organisation_id,environment,issuer,audience,subject,role,token_hash,approval_reference,created_by,expires_at,issued_by_identity_hash,purpose,invited_email) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)",
        [
          id,
          this.organisationId,
          this.environment,
          this.settings.issuer,
          this.settings.audience,
          boundSubject,
          role,
          digest(code),
          emailOnly ? `EMAIL-${id}` : approvalReference,
          actor?.id || null,
          expiresAt,
          issuerHash,
          actor ? 'staff' : 'initial_owner',
          emailOnly ? email : null,
        ],
      );
      if (sendEmail) {
        await client.query(
          "INSERT INTO twe.staff_invitation_deliveries(invitation_id,organisation_id,environment,recipient_email) VALUES($1,$2,$3,$4)",
          [id, this.organisationId, this.environment, email],
        );
      }
      await this.audit(
        client,
        actor?.id || null,
        actor
          ? "staff.invitation_issued"
          : "staff.initial_owner_invitation_issued",
        id,
        requestId,
      );
      return { id, ...(sendEmail ? { delivery: "queued" } : { code }), role, expiresAt };
    });
  }
  async list(actor) {
    return transaction(this.pool, async (client) => {
      await this.checkOwner(client, actor);
      return (
        await client.query(
          "SELECT i.id,i.role,i.invited_email,i.created_at,i.expires_at,i.accepted_at,i.revoked_at,d.status AS delivery_status FROM twe.staff_invitations i LEFT JOIN twe.staff_invitation_deliveries d ON d.invitation_id=i.id AND d.organisation_id=i.organisation_id WHERE i.organisation_id=$1 ORDER BY i.created_at DESC LIMIT 100",
          [this.organisationId],
        )
      ).rows;
    });
  }
  async revoke({ actor, identity, id, requestId }) {
    return transaction(this.pool, async (client) => {
      await this.lock(client);
      let allowedRole = 'owner';
      if (actor) { const current = await this.checkOwner(client, actor); allowedRole = current.role === 'platform_admin' ? null : 'editor'; }
      else if (!this.installer(identity) || (await this.ownerExists(client)))
        deny();
      const result = await client.query(
        "UPDATE twe.staff_invitations SET revoked_at=now() WHERE organisation_id=$1 AND id=$2 AND ($3::text IS NULL OR role=$3) AND purpose=$4 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id",
        [this.organisationId, id, allowedRole,actor ? 'staff' : 'initial_owner'],
      );
      if (!result.rowCount) deny();
      await client.query(
        "UPDATE twe.staff_invitation_deliveries SET status='cancelled',lease_token=NULL,lease_until=NULL,last_error='invitation_revoked' WHERE organisation_id=$1 AND invitation_id=$2 AND status IN ('pending','processing')",
        [this.organisationId, id],
      );
      await this.audit(
        client,
        actor?.id || null,
        "staff.invitation_revoked",
        id,
        requestId,
      );
      return { revoked: true };
    });
  }
  async limitAttempts(identity) {
    if (!this.matches(identity)) deny();
    // Intentionally committed separately: invalid claims must consume the limit.
    const {
      rows: [attempt],
    } = await this.pool.query(
      "INSERT INTO twe.activation_attempts(organisation_id,identity_hash) VALUES($1,$2) ON CONFLICT(organisation_id,identity_hash) DO UPDATE SET attempts=CASE WHEN twe.activation_attempts.window_start < now()-interval '15 minutes' THEN 1 ELSE twe.activation_attempts.attempts+1 END, window_start=CASE WHEN twe.activation_attempts.window_start < now()-interval '15 minutes' THEN now() ELSE twe.activation_attempts.window_start END RETURNING attempts",
      [
        this.organisationId,
        digest(`${identity.issuer}\n${identity.subject}\n${identity.audience}`),
      ],
    );
    if (attempt.attempts > 10)
      throw new ContentError(
        429,
        "rate_limited",
        "Too many activation attempts. Wait 15 minutes before trying again.",
      );
  }
  async preview(identity, code) {
    await this.limitAttempts(identity);
    return transaction(this.pool, async (client) => {
      const {
        rows: [invite],
      } = await client.query(
        "SELECT role,purpose,created_by,expires_at,subject,invited_email FROM twe.staff_invitations WHERE organisation_id=$1 AND environment=$2 AND issuer=$3 AND audience=$4 AND token_hash=$5 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()",
        [
          this.organisationId,
          this.environment,
          identity.issuer,
          identity.audience,
          digest(code),
        ],
      );
      if (!invite || !invitationMatchesIdentity(invite, identity)) deny();
      if (invite.purpose === 'initial_owner') {
        if (await this.ownerExists(client)) deny();
      } else
        await this.checkOwner(client, {
          id: invite.created_by,
          organisationId: this.organisationId,
        },invite.role);
      return { role: invite.role, expiresAt: invite.expires_at };
    });
  }
  async claim(identity, code, requestId) {
    await this.limitAttempts(identity);
    try {
      return await transaction(this.pool, async (client) => {
        await this.lock(client);
        const {
          rows: [invite],
        } = await client.query(
          "SELECT * FROM twe.staff_invitations WHERE organisation_id=$1 AND token_hash=$2 FOR UPDATE",
          [this.organisationId, digest(code)],
        );
        if (
          !invite ||
          invite.environment !== this.environment ||
          invite.issuer !== identity.issuer ||
          invite.audience !== identity.audience ||
          !invitationMatchesIdentity(invite, identity) ||
          invite.accepted_at ||
          invite.revoked_at ||
          new Date(invite.expires_at) <= new Date()
        )
          deny();
        if (invite.purpose === 'initial_owner') {
          if (await this.ownerExists(client)) deny();
        } else
          await this.checkOwner(client, {
            id: invite.created_by,
            organisationId: this.organisationId,
          },invite.role);
        const existing = await client.query(
          "SELECT 1 FROM twe.staff_users WHERE issuer=$1 AND subject=$2",
          [identity.issuer, identity.subject],
        );
        if (existing.rowCount) deny();
        const id = randomUUID();
        await client.query(
          "INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,access_audience,role,active) VALUES($1,$2,$3,$4,$5,$6,true)",
          [
            id,
            this.organisationId,
            identity.issuer,
            identity.subject,
            identity.audience,
            invite.role,
          ],
        );
        await client.query(
          "UPDATE twe.staff_invitations SET accepted_at=now() WHERE id=$1 AND organisation_id=$2",
          [invite.id, this.organisationId],
        );
        await client.query(
          "INSERT INTO twe.tutorial_progress(organisation_id,user_id) VALUES($1,$2)",
          [this.organisationId, id],
        );
        await this.audit(
          client,
          id,
          "staff.invitation_accepted",
          invite.id,
          requestId,
        );
        return { activated: true, role: invite.role };
      });
    } catch (error) {
      await this.audit(
        this.pool,
        null,
        "staff.activation_denied",
        null,
        requestId,
      );
      throw error;
    }
  }
}
