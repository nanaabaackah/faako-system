import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { createErrorResponse, createSuccessResponse } from "@faako/api-contracts";
import { transaction } from "../db/database.js";
import { CONTINUATION_TTL_MS } from "./continuation-links.js";
import { DETAILED_FORM_ID } from "./questionnaires/configuration.js";
import { QUESTIONNAIRE_VERSION } from "./questionnaires/index.js";
import { questionnaireInvitationTemplate } from "../notifications/enquiry-template.js";
import { activeTransactionalCopy } from "../notifications/transactional-templates.js";

// Owner decisions, 28 December 2026.
export const INVITATION_COOLDOWN_MINUTES = 10;
export const INVITATIONS_PER_ENQUIRY_PER_DAY = 3;
export const INVITATIONS_PER_DAY = 30;
const TEMPLATE = "questionnaire-invitation";
const testMailbox = "testing@travelwitheasegh.com";
const email = z.string().email().max(254);
const uuid = z.string().uuid();
const longDate = value => new Intl.DateTimeFormat("en-GH", { dateStyle: "long", timeZone: "Africa/Accra" }).format(new Date(value));

// Website enquiries and staff-recorded ones (WhatsApp, phone, walk-in…) can
// both be continued with the questionnaire.
export const continuableEnquiry = details => ["website_intake", "website_progressive_enquiry"].includes(details?.source)
  || /^manual_[a-z_]{1,40}$/.test(details?.source || "");

export class InvitationError extends Error {
  constructor(status, code, message) { super(message); Object.assign(this, { status, code }); }
}

// Only the newest link opens: a link older than the latest send is refused.
// A send that was never delivered does not replace the link before it.
export async function latestInvitationExpiry(db, organisationId, enquiryId) {
  const { rows } = await db.query(
    `SELECT max(link_expires_at) AS expires_at FROM twe.questionnaire_invitations
     WHERE organisation_id=$1 AND enquiry_id=$2 AND delivery_status NOT IN ('failed','cancelled')`,
    [organisationId, enquiryId]);
  return rows[0]?.expires_at ? new Date(rows[0].expires_at).getTime() : null;
}
export const linkIsCurrent = (linkExpiresAt, latest) => latest === null || new Date(linkExpiresAt).getTime() >= latest;

async function sendLimits(db, organisationId, environment, enquiryId) {
  return (await db.query(`SELECT
      count(*) FILTER (WHERE enquiry_id=$3 AND created_at>now()-make_interval(mins=>$4))::int AS recent,
      count(*) FILTER (WHERE enquiry_id=$3 AND created_at>now()-interval '24 hours')::int AS enquiry_today,
      count(*) FILTER (WHERE created_at>now()-interval '24 hours')::int AS today
    FROM twe.questionnaire_invitations WHERE organisation_id=$1 AND environment=$2 AND created_at>now()-interval '24 hours'`,
  [organisationId, environment, enquiryId, INVITATION_COOLDOWN_MINUTES])).rows[0];
}

// Why a send is refused, or null. The history uses it too, so the CMS shows
// the same reason the API would give.
function sendBlocker(enquiry, limits) {
  if (enquiry.archived_at) return new InvitationError(409, "conflict", "Restore this enquiry before sending the questionnaire.");
  if (!continuableEnquiry(enquiry.details)) return new InvitationError(409, "conflict", "This enquiry can't receive the questionnaire.");
  if (enquiry.details.questionnaireCompletedAt) return new InvitationError(409, "conflict", "The questionnaire is already completed.");
  if (!email.safeParse(enquiry.contact?.email).success) return new InvitationError(409, "conflict", "Add an email address to send the questionnaire.");
  if (limits.recent) return new InvitationError(429, "rate_limited", `The questionnaire was sent in the last ${INVITATION_COOLDOWN_MINUTES} minutes. Wait before sending it again.`);
  if (limits.enquiry_today >= INVITATIONS_PER_ENQUIRY_PER_DAY) return new InvitationError(429, "rate_limited", `The questionnaire can be sent ${INVITATIONS_PER_ENQUIRY_PER_DAY} times a day for one enquiry. Try again tomorrow.`);
  if (limits.today >= INVITATIONS_PER_DAY) return new InvitationError(429, "rate_limited", "Today's questionnaire sending limit has been reached. Try again tomorrow.");
  return null;
}

const view = row => ({
  id: row.id, sentAt: row.created_at, sentBy: row.sent_by_name || "Staff member",
  questionnaireVersion: row.questionnaire_version, linkExpiresAt: row.link_expires_at,
  deliveryStatus: row.delivery_status, emailStatus: row.email_status || null,
});

export class QuestionnaireInvitations {
  constructor(pool, organisationId, environment, links, { clock = Date.now } = {}) {
    Object.assign(this, { pool, organisationId: uuid.parse(organisationId), environment, links, clock });
  }

  async list(enquiryId) {
    const enquiry = (await this.pool.query(
      "SELECT contact,details,archived_at FROM twe.enquiries WHERE organisation_id=$1 AND id=$2 AND anonymised_at IS NULL",
      [this.organisationId, enquiryId])).rows[0];
    if (!enquiry) throw new InvitationError(404, "not_found", "Enquiry not found.");
    const { rows } = await this.pool.query(`SELECT i.id,i.created_at,i.questionnaire_version,i.link_expires_at,i.delivery_status,m.status AS email_status,
        nullif(trim(coalesce(sp.preferred_name,sp.first_name,'')||' '||coalesce(sp.last_name,'')),'') AS sent_by_name
      FROM twe.questionnaire_invitations i
      JOIN twe.communication_messages m ON m.organisation_id=i.organisation_id AND m.id=i.message_id
      LEFT JOIN twe.staff_profiles sp ON sp.organisation_id=i.organisation_id AND sp.user_id=i.sent_by
      WHERE i.organisation_id=$1 AND i.environment=$2 AND i.enquiry_id=$3 ORDER BY i.created_at DESC LIMIT 50`,
    [this.organisationId, this.environment, enquiryId]);
    const latest = await latestInvitationExpiry(this.pool, this.organisationId, enquiryId);
    const now = this.clock();
    const completedAt = enquiry.details?.questionnaireCompletedAt || null;
    const blocked = sendBlocker(enquiry, await sendLimits(this.pool, this.organisationId, this.environment, enquiryId));
    return {
      completedAt,
      canSend: Boolean(this.links) && !blocked,
      unavailableReason: !this.links ? "Questionnaire links aren't set up in this environment." : blocked?.message || null,
      items: rows.map(row => ({ ...view(row),
        current: !completedAt && !["failed", "cancelled"].includes(row.delivery_status)
          && new Date(row.link_expires_at).getTime() === latest && latest > now })),
    };
  }

  async send(enquiryId, idempotencyKey, actor, requestId) {
    if (!this.links) throw new InvitationError(503, "service_unavailable", "Questionnaire links aren't set up in this environment.");
    return transaction(this.pool, async client => {
      // One sender at a time per business, so the daily limits can't be raced.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`twe-questionnaire-invitations:${this.organisationId}`]);
      const replay = (await client.query(
        "SELECT i.*,m.status AS email_status FROM twe.questionnaire_invitations i JOIN twe.communication_messages m ON m.organisation_id=i.organisation_id AND m.id=i.message_id WHERE i.organisation_id=$1 AND i.id=$2",
        [this.organisationId, idempotencyKey])).rows[0];
      if (replay) {
        if (replay.enquiry_id !== enquiryId) throw new InvitationError(409, "conflict", "This send reference was already used. Refresh and try again.");
        return { invitation: view(replay), replayed: true };
      }
      const enquiry = (await client.query(
        "SELECT id,kind,contact,details,archived_at,anonymised_at FROM twe.enquiries WHERE organisation_id=$1 AND id=$2 FOR UPDATE",
        [this.organisationId, enquiryId])).rows[0];
      if (!enquiry || enquiry.anonymised_at) throw new InvitationError(404, "not_found", "Enquiry not found.");
      const blocked = sendBlocker(enquiry, await sendLimits(client, this.organisationId, this.environment, enquiryId));
      if (blocked) throw blocked;

      // Staff-recorded enquiries have no questionnaire yet: pin the active one,
      // as the website does when an enquiry arrives.
      // Website enquiries without a pin keep the built-in questionnaire, as
      // their first link does.
      let version = enquiry.details.pinnedQuestionnaireVersion || QUESTIONNAIRE_VERSION;
      if (!enquiry.details.pinnedQuestionnaireVersion && /^manual_/.test(enquiry.details.source)) {
        await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 0))", [`twe-detailed:${this.organisationId}`]);
        const active = (await client.query("SELECT active_version FROM twe.enquiry_form_drafts WHERE organisation_id=$1 AND form_id=$2", [this.organisationId, DETAILED_FORM_ID])).rows[0]?.active_version;
        version = active > 1 ? `cms.${active}` : QUESTIONNAIRE_VERSION;
        await client.query(
          "UPDATE twe.enquiries SET details=jsonb_set(details,'{pinnedQuestionnaireVersion}',to_jsonb($3::text)),version=version+1,updated_at=now() WHERE organisation_id=$1 AND id=$2",
          [this.organisationId, enquiryId, version]);
      }
      // Every send starts a fresh 14 days from now.
      const link = this.links.issue(enquiryId, this.clock());
      const copy = await activeTransactionalCopy(client, this.organisationId, TEMPLATE);
      const subject = questionnaireInvitationTemplate({ url: link.url, openUntil: longDate(link.expiresAt), staging: this.environment !== "production",
        name: enquiry.contact.name || "", destination: enquiry.details.destination || "", copy }).subject;
      const messageId = randomUUID();
      await client.query(`INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,recipient_name,template_key,subject)
        VALUES($1,$2,$3,'enquiry',$4,$5,$6,$7,$8)`, [messageId, this.organisationId, this.environment, enquiryId,
        enquiry.contact.email, enquiry.contact.name || null, TEMPLATE, subject.slice(0, 300)]);
      const { rows } = await client.query(`INSERT INTO twe.questionnaire_invitations
          (id,organisation_id,environment,enquiry_id,message_id,questionnaire_version,link_expires_at,sent_by,request_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [idempotencyKey, this.organisationId, this.environment, enquiryId, messageId, version, link.expiresAt, actor.id, requestId]);
      await client.query("INSERT INTO twe.audit_records (id,organisation_id,actor_id,action,record_id,request_id) VALUES ($1,$2,$3,'enquiries.questionnaire_sent',$4,$5)",
        [randomUUID(), this.organisationId, actor.id, enquiryId, requestId]);
      return { invitation: view({ ...rows[0], email_status: "queued" }), replayed: false };
    });
  }
}

export function questionnaireInvitationRoutes({ service, auth, limiter }) {
  const router = Router();
  const send = (req, res, data, status = 200) => res.status(status).json(createSuccessResponse(data, { requestId: req.requestId }));
  const fail = (req, res, error) => res.status(error.status).json(createErrorResponse({ code: error.code, message: error.message }, { requestId: req.requestId }));
  const id = req => uuid.safeParse(req.params.id);
  router.get("/:id/questionnaire-invitations", auth.requirePermission("enquiries.read"), async (req, res, next) => {
    const enquiryId = id(req);
    if (!enquiryId.success) return fail(req, res, new InvitationError(400, "validation_error", "Invalid enquiry reference."));
    try { return send(req, res, await service.list(enquiryId.data)); }
    catch (error) { return error instanceof InvitationError ? fail(req, res, error) : next(error); }
  });
  // Emails a client, so it is limited per staff member as well as per enquiry.
  router.post("/:id/questionnaire-invitations", auth.requireMutation, auth.requirePermission("enquiries.write"),
    limiter({ limit: 20, windowMs: 10 * 60_000, key: req => req.staff?.id || req.ip || "unknown" }), async (req, res, next) => {
      const enquiryId = id(req);
      const body = z.object({ idempotencyKey: uuid }).strict().safeParse(req.body);
      if (!enquiryId.success || !body.success) return fail(req, res, new InvitationError(400, "validation_error", "Check the questionnaire send request."));
      try {
        const result = await service.send(enquiryId.data, body.data.idempotencyKey, req.staff, req.requestId);
        return send(req, res, result.invitation, result.replayed ? 200 : 201);
      } catch (error) { return error instanceof InvitationError ? fail(req, res, error) : next(error); }
    });
  return router;
}

// Delivery, as for feedback emails: each send is claimed, sent once under a
// stable provider key and reconciled with its communication message.
export class QuestionnaireInvitationOutbox {
  constructor(pool, organisationId, config, links) {
    Object.assign(this, { pool, organisationId, config, links });
  }

  async claim() {
    return transaction(this.pool, async client => (await client.query(`WITH candidate AS (
        SELECT id FROM twe.questionnaire_invitations WHERE organisation_id=$1 AND environment=$2 AND attempts<5
          AND (first_attempt_at IS NULL OR first_attempt_at>now()-interval '23 hours')
          AND ((delivery_status='pending' AND available_at<=now()) OR (delivery_status='processing' AND lease_until<=now()))
        ORDER BY available_at,created_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
      UPDATE twe.questionnaire_invitations o SET delivery_status='processing',attempts=attempts+1,lease_token=$3,lease_until=now()+interval '1 minute',
        first_attempt_at=COALESCE(first_attempt_at,now())
      FROM candidate c WHERE o.id=c.id RETURNING o.*`, [this.organisationId, this.config.environment, randomUUID()])).rows[0]);
  }

  payload(job, enquiry, copy) {
    const production = this.config.environment === "production";
    if (production && !email.safeParse(enquiry.contact?.email).success) throw new Error("questionnaire_invitation_blocked");
    // Re-signs the same link that was recorded when staff pressed send.
    const link = this.links.issue(job.enquiry_id, new Date(job.link_expires_at).getTime() - CONTINUATION_TTL_MS);
    if (new Date(link.expiresAt).getTime() !== new Date(job.link_expires_at).getTime()) throw new Error("questionnaire_invitation_blocked");
    return { from: this.config.from, to: [production ? enquiry.contact.email : testMailbox],
      ...questionnaireInvitationTemplate({ url: link.url, openUntil: longDate(link.expiresAt), staging: !production,
        name: enquiry.contact.name || "", destination: enquiry.details.destination || "", copy }) };
  }

  async dispatch(job, sender) {
    return transaction(this.pool, async client => {
      const leased = (await client.query(`SELECT o.*,m.provider_id FROM twe.questionnaire_invitations o JOIN twe.communication_messages m ON m.organisation_id=o.organisation_id AND m.id=o.message_id
        WHERE o.organisation_id=$1 AND o.id=$2 AND o.lease_token=$3 AND o.delivery_status='processing' AND o.lease_until>now() FOR UPDATE OF o`,
      [this.organisationId, job.id, job.lease_token])).rows[0];
      if (!leased) throw new Error("delivery_lease_lost");
      if (leased.provider_id) return;
      const enquiry = (await client.query("SELECT contact,details,anonymised_at FROM twe.enquiries WHERE organisation_id=$1 AND id=$2 FOR SHARE",
        [this.organisationId, job.enquiry_id])).rows[0];
      // A completed questionnaire, an anonymised enquiry or a link already
      // replaced by a newer send never goes out.
      const latest = await latestInvitationExpiry(client, this.organisationId, job.enquiry_id);
      if (!enquiry || enquiry.anonymised_at || enquiry.details?.questionnaireCompletedAt || !linkIsCurrent(job.link_expires_at, latest)
        || new Date(job.link_expires_at).getTime() <= Date.now()) throw new Error("questionnaire_invitation_blocked");
      const copy = await activeTransactionalCopy(client, this.organisationId, TEMPLATE);
      const providerId = await sender.sendMessage(this.payload(job, enquiry, copy), `twe-${this.config.environment}-questionnaire-invitation-${job.message_id}`);
      const result = await client.query(`UPDATE twe.communication_messages SET provider_id=$3,status=CASE WHEN status='queued' THEN 'sent' ELSE status END,updated_at=now(),
          status_updated_at=CASE WHEN status='queued' THEN now() ELSE status_updated_at END
        WHERE organisation_id=$1 AND id=$2 AND (provider_id IS NULL OR provider_id=$3)`, [this.organisationId, job.message_id, providerId]);
      if (result.rowCount !== 1) throw new Error("provider_reconciliation_required");
    });
  }

  async finish(job) {
    await this.pool.query("UPDATE twe.questionnaire_invitations SET delivery_status='sent',lease_token=NULL,lease_until=NULL,last_error_code=NULL WHERE organisation_id=$1 AND id=$2 AND lease_token=$3",
      [this.organisationId, job.id, job.lease_token]);
  }

  async fail(job, blocked = false, code = "delivery_failed") {
    await transaction(this.pool, async client => {
      const { rows } = await client.query(`UPDATE twe.questionnaire_invitations SET delivery_status=CASE WHEN $4 THEN 'cancelled' WHEN attempts>=5 OR first_attempt_at<now()-interval '23 hours' THEN 'failed' ELSE 'pending' END,
          available_at=now()+interval '1 minute'*power(2,attempts),lease_token=NULL,lease_until=NULL,last_error_code=$5
        WHERE organisation_id=$1 AND id=$2 AND lease_token=$3 RETURNING delivery_status`, [this.organisationId, job.id, job.lease_token, blocked, code.slice(0, 120)]);
      if (rows[0] && rows[0].delivery_status !== "pending") await client.query(`UPDATE twe.communication_messages SET status='failed',last_error_code=$3,updated_at=now(),status_updated_at=now()
        WHERE organisation_id=$1 AND id=$2 AND status='queued'`, [this.organisationId, job.message_id, blocked ? "not_sent" : code.slice(0, 120)]);
    });
  }

  async expire() {
    await this.pool.query(`UPDATE twe.questionnaire_invitations SET delivery_status='failed',lease_token=NULL,lease_until=NULL,last_error_code='delivery_window_closed'
      WHERE organisation_id=$1 AND environment=$2 AND delivery_status IN ('pending','processing') AND (lease_until IS NULL OR lease_until<=now())
        AND (attempts>=5 OR first_attempt_at<now()-interval '23 hours')`, [this.organisationId, this.config.environment]);
  }
}

export async function deliverOneQuestionnaireInvitation(outbox, sender, logger) {
  const job = await outbox.claim();
  if (!job) return false;
  try {
    await outbox.dispatch(job, sender);
    await outbox.finish(job);
  } catch (error) {
    const blocked = error?.message === "questionnaire_invitation_blocked";
    await outbox.fail(job, blocked, blocked ? "not_sent" : "delivery_failed");
    if (!blocked) logger?.warn({ eventName: "questionnaire_invitation.delivery_failed", jobId: job.id }, "Questionnaire invitation delivery requires review or retry");
  }
  return true;
}
