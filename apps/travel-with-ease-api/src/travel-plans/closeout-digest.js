import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db/database.js";
import { reviewNotificationTemplate } from "../notifications/enquiry-template.js";
import { testMailbox } from "../notifications/review-notifications.js";

// The daily closeout summary for each Owner: trips completed automatically and
// trips past their date that something still blocks. References only, never
// traveller details or amounts. Outside production it goes to the test mailbox.
const email = z.string().email().max(254);
const reference = /^TP-[A-F0-9]{12}$/;
const listed = (references, total) => references.join(", ") + (total > references.length ? ` and ${total - references.length} more` : "");

export function tripCloseoutDigestPayload(config, job, verifiedEmail) {
  if (job.environment !== config.environment || ![...job.completed_references, ...job.blocked_references].every(value => reference.test(value))) throw new Error("delivery_configuration_changed");
  if (config.environment === "production" && !email.safeParse(verifiedEmail).success) throw new Error("recipient_unverified");
  const url = new URL("/", config.portalOrigin);
  url.searchParams.set("section", "plans");
  url.searchParams.set("lifecycle", "awaiting_closeout");
  const parts = [];
  if (job.completed_total) parts.push(`${job.completed_total === 1 ? "1 trip was" : job.completed_total + " trips were"} completed automatically: ${listed(job.completed_references, job.completed_total)}.`);
  if (job.blocked_total) parts.push(`${job.blocked_total === 1 ? "1 finished trip is" : job.blocked_total + " finished trips are"} past the automatic completion date but something still needs doing: ${listed(job.blocked_references, job.blocked_total)}. Open the closeout checklist on each to see what.`);
  return {
    from: config.from, to: [config.environment === "production" ? verifiedEmail : testMailbox],
    ...reviewNotificationTemplate({ heading: "Trip closeout summary", message: parts.join(" "), ctaUrl: url.href, staging: config.environment !== "production" }),
  };
}

export class TripCloseoutDigestOutbox {
  constructor(pool, organisationId, config) { Object.assign(this, { pool, organisationId, config }); }

  // An active Owner's verified address, as for review notifications.
  async recipient(client, job) {
    const { rows } = await client.query(
      `SELECT u.id,coalesce(u.notification_email,identity.invited_email) AS email FROM twe.staff_users u
       LEFT JOIN LATERAL (
         SELECT i.invited_email FROM twe.staff_invitations i
         WHERE i.organisation_id=u.organisation_id AND i.environment=$2 AND i.issuer=u.issuer
           AND i.subject=u.subject AND i.audience IS NOT DISTINCT FROM u.access_audience
           AND i.accepted_at IS NOT NULL AND i.invited_email IS NOT NULL
         ORDER BY i.accepted_at DESC LIMIT 1
       ) identity ON true
       WHERE u.organisation_id=$1 AND u.id=$3 AND u.active AND u.role='owner'`,
      [this.organisationId, this.config.environment, job.recipient_id]);
    return rows[0];
  }

  async claim() {
    return transaction(this.pool, async client => {
      await client.query(`UPDATE twe.trip_closeout_digests SET status='failed',last_error='retry_window_expired',lease_token=NULL,lease_until=NULL
        WHERE organisation_id=$1 AND environment=$2 AND status IN ('pending','processing') AND (lease_until IS NULL OR lease_until<=now())
          AND (attempts>=5 OR first_attempt_at<now()-interval '23 hours')`, [this.organisationId, this.config.environment]);
      const { rows } = await client.query(`WITH candidate AS (SELECT id FROM twe.trip_closeout_digests
          WHERE organisation_id=$1 AND environment=$2 AND ((status='pending' AND available_at<=now()) OR (status='processing' AND lease_until<=now()))
          ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
        UPDATE twe.trip_closeout_digests d SET status='processing',attempts=attempts+1,lease_token=$3,lease_until=now()+interval '1 minute',
          first_attempt_at=COALESCE(first_attempt_at,now()) FROM candidate c WHERE d.id=c.id RETURNING d.*`,
      [this.organisationId, this.config.environment, randomUUID()]);
      const job = rows[0];
      if (!job) return undefined;
      const recipient = await this.recipient(client, job);
      try {
        if (!recipient) throw new Error("recipient_unavailable");
        job.payload = tripCloseoutDigestPayload(this.config, job, recipient.email);
      } catch (error) {
        const reason = ["recipient_unavailable", "recipient_unverified"].includes(error.message) ? error.message : "delivery_configuration_changed";
        await client.query("UPDATE twe.trip_closeout_digests SET status='failed',last_error=$3,lease_token=NULL,lease_until=NULL WHERE organisation_id=$1 AND id=$2",
          [this.organisationId, job.id, reason]);
        return undefined;
      }
      return job;
    });
  }

  async finish(job, providerId) {
    return transaction(this.pool, async client => {
      const changed = await client.query(`UPDATE twe.trip_closeout_digests SET status='sent',provider_id=$4,lease_token=NULL,lease_until=NULL,last_error=NULL,resolved_at=now()
        WHERE organisation_id=$1 AND id=$2 AND status='processing' AND lease_token=$3`, [this.organisationId, job.id, job.lease_token, providerId]);
      if (changed.rowCount !== 1) return false;
      await client.query(`INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,template_key,subject,status,provider_id)
        VALUES($1,$2,$3,'communication',$4,$5,'staff-trip-closeout-summary',$6,'sent',$7)
        ON CONFLICT(environment,provider_id) WHERE provider_id IS NOT NULL DO NOTHING`,
      [randomUUID(), this.organisationId, this.config.environment, job.id, job.payload.to[0], job.payload.subject, providerId]);
      return true;
    });
  }

  async fail(job) {
    await this.pool.query(`UPDATE twe.trip_closeout_digests SET status=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,
        available_at=now()+interval '1 minute'*power(2,attempts),lease_token=NULL,lease_until=NULL,last_error='delivery_failed'
      WHERE organisation_id=$1 AND id=$2 AND status='processing' AND lease_token=$3`, [this.organisationId, job.id, job.lease_token]);
  }
}

export async function deliverOneTripCloseoutDigest(outbox, sender, logger) {
  const job = await outbox.claim();
  if (!job) return false;
  try {
    const { from, to, subject, text, html } = job.payload;
    const providerId = await sender.sendMessage({ from, to, subject, text, html }, "twe-" + job.environment + "-closeout-" + job.id);
    if (!(await outbox.finish(job, providerId))) logger?.warn({ eventName: "trip_closeout_digest.lease_lost", jobId: job.id }, "Closeout summary requires reconciliation");
  } catch {
    await outbox.fail(job);
    logger?.warn({ eventName: "trip_closeout_digest.failed", jobId: job.id }, "Closeout summary follows bounded retry policy");
  }
  return true;
}
