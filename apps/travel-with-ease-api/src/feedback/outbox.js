import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db/database.js";
import { feedbackTemplate } from "../notifications/enquiry-template.js";
import { activeTransactionalCopy } from "../notifications/transactional-templates.js";

const testMailbox = "testing@travelwitheasegh.com";
const email = z.string().email().max(254);
const slugs = Object.freeze({ request: "feedback-request", reminder: "feedback-reminder", thanks: "feedback-thanks", staff: "feedback-staff" });
const longDate = value => new Intl.DateTimeFormat("en-GH", { dateStyle: "long", timeZone: "UTC" }).format(new Date(new Date(value).getTime() - 1000));

// Every email goes to the traveller in production. Elsewhere, all feedback
// email goes to the shared test mailbox, as for proposals and travel packs.
export function feedbackPayload({ config, linkConfig, capabilities }, job, request, extra = {}) {
  if (request.environment !== config.environment || linkConfig.environment !== config.environment) throw new Error("delivery_configuration_changed");
  const staging = config.environment !== "production";
  if (job.kind === "staff") {
    const url = new URL("/", config.portalOrigin);
    url.searchParams.set("section", "feedback");
    url.searchParams.set("feedback", request.id);
    if (!staging && !email.safeParse(extra.to).success) throw new Error("recipient_unverified");
    return { from: config.from, to: [staging ? testMailbox : extra.to],
      ...feedbackTemplate({ kind: "staff", url: url.href, staging, rating: extra.rating ?? null, followUp: Boolean(extra.followUp) }) };
  }
  let url = "";
  if (job.kind !== "thanks") {
    const link = new URL("/feedback", linkConfig.siteOrigin);
    link.hash = "t=" + capabilities.issue(request);
    url = link.href;
  }
  return { from: config.from, to: [staging ? testMailbox : request.recipient_email],
    ...feedbackTemplate({ kind: job.kind, url, staging, name: request.recipient_name || "", destination: request.destination || "",
      endDate: request.trip_end_date, openUntil: request.expires_at ? longDate(request.expires_at) : "", ...(extra.copy ? { copy: extra.copy } : {}) }) };
}

// A request or reminder is only sent while it is still the traveller's live
// link; a cancelled, answered or replaced request never goes out.
export function canDispatchFeedback(job, request, now = Date.now()) {
  if (!request) return false;
  if (job.kind === "request") return request.status === "sent" && job.sequence === request.generation && new Date(request.expires_at).getTime() > now;
  if (job.kind === "reminder") return request.status === "sent" && Math.floor(job.sequence / 10) === request.generation && new Date(request.expires_at).getTime() > now;
  return request.status === "submitted";
}

export class FeedbackOutbox {
  constructor(pool, organisationId, config, linkConfig, capabilities) {
    Object.assign(this, { pool, organisationId, config, linkConfig, capabilities });
  }

  async claim() {
    return transaction(this.pool, async client => {
      const { rows } = await client.query(`WITH candidate AS (
          SELECT id FROM twe.feedback_outbox WHERE organisation_id=$1 AND environment=$2 AND attempts<5
            AND (first_attempt_at IS NULL OR first_attempt_at>now()-interval '23 hours')
            AND ((delivery_status='pending' AND available_at<=now()) OR (delivery_status='processing' AND lease_until<=now()))
          ORDER BY available_at,created_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
        UPDATE twe.feedback_outbox o SET delivery_status='processing',attempts=attempts+1,lease_token=$3,lease_until=now()+interval '1 minute',
          first_attempt_at=COALESCE(first_attempt_at,now())
        FROM candidate c WHERE o.id=c.id RETURNING o.*`, [this.organisationId, this.config.environment, randomUUID()]);
      return rows[0];
    });
  }

  async staffRecipients(client) {
    const settings = (await client.query("SELECT recipient_staff_ids FROM twe.feedback_settings WHERE organisation_id=$1 AND environment=$2",
      [this.organisationId, this.config.environment])).rows[0];
    const chosen = settings?.recipient_staff_ids?.length ? settings.recipient_staff_ids : null;
    const { rows } = await client.query(`SELECT u.id,coalesce(u.notification_email,identity.invited_email) AS email FROM twe.staff_users u
      LEFT JOIN LATERAL (
        SELECT i.invited_email FROM twe.staff_invitations i
        WHERE i.organisation_id=u.organisation_id AND i.environment=$2 AND i.issuer=u.issuer
          AND i.subject=u.subject AND i.audience IS NOT DISTINCT FROM u.access_audience
          AND i.accepted_at IS NOT NULL AND i.invited_email IS NOT NULL
        ORDER BY i.accepted_at DESC LIMIT 1
      ) identity ON true
      WHERE u.organisation_id=$1 AND u.active AND (($3::uuid[] IS NULL AND u.role IN ('owner','platform_admin')) OR u.id=ANY($3::uuid[]))
      ORDER BY u.id`, [this.organisationId, this.config.environment, chosen]);
    return rows.filter(row => email.safeParse(row.email).success);
  }

  async dispatch(job, sender) {
    return transaction(this.pool, async client => {
      const request = (await client.query("SELECT r.*,r.trip_end_date::text AS trip_end_date FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND r.id=$3 FOR UPDATE",
        [this.organisationId, this.config.environment, job.request_id])).rows[0];
      const leased = (await client.query(`SELECT o.*,m.provider_id FROM twe.feedback_outbox o JOIN twe.communication_messages m ON m.organisation_id=o.organisation_id AND m.id=o.message_id
        WHERE o.organisation_id=$1 AND o.id=$2 AND o.lease_token=$3 AND o.delivery_status='processing' AND o.lease_until>now() FOR UPDATE OF o`,
      [this.organisationId, job.id, job.lease_token])).rows[0];
      if (!leased) throw new Error("delivery_lease_lost");
      if (leased.provider_id) return;
      if (!canDispatchFeedback(job, request)) throw new Error("feedback_delivery_blocked");
      const key = `twe-${this.config.environment}-feedback-${job.message_id}`;
      let providerId;
      if (job.kind === "staff") {
        const response = (await client.query("SELECT rating FROM twe.feedback_responses WHERE organisation_id=$1 AND request_id=$2 ORDER BY version DESC LIMIT 1",
          [this.organisationId, request.id])).rows[0];
        const followUp = (await client.query("SELECT 1 FROM twe.feedback_followups WHERE organisation_id=$1 AND request_id=$2 AND status='follow_up' LIMIT 1",
          [this.organisationId, request.id])).rowCount > 0;
        const recipients = this.config.environment === "production" ? await this.staffRecipients(client) : [{ id: "test", email: testMailbox }];
        if (!recipients.length) throw new Error("feedback_delivery_blocked");
        for (const recipient of recipients) {
          const id = await sender.sendMessage(feedbackPayload(this, job, request, { to: recipient.email, rating: response?.rating, followUp }),
            recipients.length > 1 ? `${key}-${recipient.id}` : key);
          providerId ||= id;
        }
      } else {
        const copy = await activeTransactionalCopy(client, this.organisationId, slugs[job.kind]);
        providerId = await sender.sendMessage(feedbackPayload(this, job, request, { copy }), key);
      }
      const result = await client.query(`UPDATE twe.communication_messages SET provider_id=$3,status=CASE WHEN status='queued' THEN 'sent' ELSE status END,updated_at=now(),
          status_updated_at=CASE WHEN status='queued' THEN now() ELSE status_updated_at END
        WHERE organisation_id=$1 AND id=$2 AND (provider_id IS NULL OR provider_id=$3)`, [this.organisationId, job.message_id, providerId]);
      if (result.rowCount !== 1) throw new Error("provider_reconciliation_required");
    });
  }

  async finish(job) {
    await this.pool.query("UPDATE twe.feedback_outbox SET delivery_status='sent',lease_token=NULL,lease_until=NULL,last_error_code=NULL WHERE organisation_id=$1 AND id=$2 AND lease_token=$3",
      [this.organisationId, job.id, job.lease_token]);
  }

  async fail(job, blocked = false, code = "delivery_failed") {
    await transaction(this.pool, async client => {
      const { rows } = await client.query(`UPDATE twe.feedback_outbox SET delivery_status=CASE WHEN $4 THEN 'cancelled' WHEN attempts>=5 OR first_attempt_at<now()-interval '23 hours' THEN 'failed' ELSE 'pending' END,
          available_at=now()+interval '1 minute'*power(2,attempts),lease_token=NULL,lease_until=NULL,last_error_code=$5
        WHERE organisation_id=$1 AND id=$2 AND lease_token=$3 RETURNING delivery_status`, [this.organisationId, job.id, job.lease_token, blocked, code.slice(0, 120)]);
      if (rows[0] && rows[0].delivery_status !== "pending") await client.query(`UPDATE twe.communication_messages SET status='failed',last_error_code=$3,updated_at=now(),status_updated_at=now()
        WHERE organisation_id=$1 AND id=$2 AND status='queued'`, [this.organisationId, job.message_id, blocked ? "not_sent" : code.slice(0, 120)]);
    });
  }

  // Entries that ran out of attempts while nobody held them are closed.
  async expire() {
    await this.pool.query(`UPDATE twe.feedback_outbox SET delivery_status='failed',lease_token=NULL,lease_until=NULL,last_error_code='delivery_window_closed'
      WHERE organisation_id=$1 AND environment=$2 AND delivery_status IN ('pending','processing') AND (lease_until IS NULL OR lease_until<=now())
        AND (attempts>=5 OR first_attempt_at<now()-interval '23 hours')`, [this.organisationId, this.config.environment]);
  }
}

export async function deliverOneFeedback(outbox, sender, logger) {
  const job = await outbox.claim();
  if (!job) return false;
  try {
    await outbox.dispatch(job, sender);
    await outbox.finish(job);
  } catch (error) {
    const blocked = error?.message === "feedback_delivery_blocked";
    await outbox.fail(job, blocked, blocked ? "not_sent" : "delivery_failed");
    if (!blocked) logger?.warn({ eventName: "feedback.delivery_failed", jobId: job.id }, "Feedback email delivery requires review or retry");
  }
  return true;
}
