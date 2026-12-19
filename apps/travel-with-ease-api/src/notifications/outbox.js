import { randomUUID } from "node:crypto";
import { transaction } from "../db/database.js";

export class NotificationOutbox {
  constructor(pool, organisationId, environment = "test") {
    this.pool = pool;
    this.organisationId = organisationId;
    this.environment = environment;
  }
  async claim(payload) {
    return transaction(this.pool, async (client) => {
      // Never retry an ambiguous send outside the provider's 24-hour dedup window.
      await client.query(
        `UPDATE twe.notification_outbox SET status = 'failed', last_error = 'retry_window_expired',
        delivery_payload = NULL, lease_token = NULL, lease_until = NULL
        WHERE organisation_id = $1 AND status IN ('pending', 'processing')
        AND (lease_until IS NULL OR lease_until <= now())
        AND (attempts >= 5 OR first_attempt_at < now() - interval '23 hours')`,
        [this.organisationId],
      );
      const { rows } = await client.query(
        `WITH candidate AS (
        SELECT id FROM twe.notification_outbox WHERE organisation_id = $1 AND
        ((status = 'pending' AND available_at <= now()) OR (status = 'processing' AND lease_until <= now()))
        ORDER BY created_at, id FOR UPDATE SKIP LOCKED LIMIT 1
      ) UPDATE twe.notification_outbox o SET status = 'processing', attempts = attempts + 1,
        lease_token = $2, lease_until = now() + interval '1 minute', first_attempt_at = COALESCE(first_attempt_at, now()),
        delivery_payload = COALESCE(delivery_payload, $3::jsonb)
        FROM candidate WHERE o.id = candidate.id RETURNING o.*`,
        [
          this.organisationId,
          randomUUID(),
          typeof payload === "function" ? null : JSON.stringify(payload),
        ],
      );
      const job = rows[0];
      if (job && !job.delivery_payload && typeof payload === "function") {
        const enquiry = await client.query(
          `SELECT id, kind, contact, details, created_at FROM twe.enquiries
          WHERE organisation_id = $1 AND id = $2`,
          [this.organisationId, job.enquiry_id],
        );
        if (!enquiry.rows[0])
          throw new Error("notification_enquiry_unavailable");
        try {
          job.delivery_payload = await payload({
            id: enquiry.rows[0].id,
            kind: enquiry.rows[0].kind,
            notificationEvent: job.event_type || "enquiry_received",
            contact: enquiry.rows[0].contact,
            details: enquiry.rows[0].details,
            createdAt: enquiry.rows[0].created_at,
          }, client);
        } catch (error) {
          if (error?.code === "template_lookup_failed") throw error;
          // A malformed legacy contact must not roll back the lease forever and
          // starve later jobs. Retain the enquiry; flag this delivery for review.
          await client.query(
            `UPDATE twe.notification_outbox SET status = 'failed',
            last_error = 'invalid_delivery_payload', delivery_payload = NULL,
            lease_token = NULL, lease_until = NULL
            WHERE organisation_id = $1 AND id = $2`,
            [this.organisationId, job.id],
          );
          return undefined;
        }
        await client.query(
          `UPDATE twe.notification_outbox SET delivery_payload = $3::jsonb
          WHERE organisation_id = $1 AND id = $2`,
          [this.organisationId, job.id, JSON.stringify(job.delivery_payload)],
        );
      }
      return job;
    });
  }
  async finish(job, providerIds) {
    const ids = typeof providerIds === "string" ? { customer: providerIds, staff: null } : providerIds;
    return transaction(this.pool, async client => {
      const result = await client.query(
        `UPDATE twe.notification_outbox SET status = 'sent', provider_id = $1,
        delivery_payload = NULL, lease_until = NULL, lease_token = NULL, last_error = NULL
        WHERE organisation_id = $2 AND id = $3
        AND status = 'processing' AND lease_token = $4`,
        [ids.customer, this.organisationId, job.id, job.lease_token],
      );
      if (result.rowCount !== 1) return false;
      const messages = [
        { providerId: ids.customer, template: job.event_type === "questionnaire_submitted" ? "questionnaire-acknowledgement" : "enquiry-acknowledgement", payload: job.delivery_payload },
        { providerId: ids.staff, template: "enquiry-staff-notification", payload: job.delivery_payload?.staff },
      ].filter(item => item.providerId && item.payload);
      for (const item of messages) await client.query(
        `INSERT INTO twe.communication_messages
           (id,organisation_id,environment,business_record_type,business_record_id,
            recipient_email,template_key,subject,status,provider_id)
         VALUES ($1,$2,$3,'enquiry',$4,$5,$6,$7,'sent',$8)
         ON CONFLICT (environment,provider_id) WHERE provider_id IS NOT NULL DO NOTHING`,
        [randomUUID(), this.organisationId, this.environment, job.enquiry_id,
          item.payload.to[0], item.template, item.payload.subject, item.providerId],
      );
      return true;
    });
  }
  async fail(job, reason = "delivery_failed") {
    await this.pool.query(
      `UPDATE twe.notification_outbox SET status = CASE WHEN attempts >= 5 OR $4 = 'legacy_cc_review_required' THEN 'failed' ELSE 'pending' END,
      available_at = now() + interval '1 minute' * power(2, attempts), lease_until = NULL, lease_token = NULL,
      delivery_payload = CASE WHEN attempts >= 5 OR $4 = 'legacy_cc_review_required' THEN NULL ELSE delivery_payload END,
      last_error = $4 WHERE organisation_id = $1 AND id = $2 AND status = 'processing' AND lease_token = $3`,
      [this.organisationId, job.id, job.lease_token, ["provider_rejected", "delivery_configuration_changed", "invalid_provider_response", "legacy_cc_review_required"].includes(reason) ? reason : "delivery_failed"],
    );
  }
}

export async function deliverOne(outbox, sender, logger) {
  const job = await outbox.claim((contact, client) => sender.preparePayload ? sender.preparePayload(contact, client) : sender.payload(contact));
  if (!job) return false;
  try {
    const providerIds = await sender.send(job);
    if (!(await outbox.finish(job, providerIds)))
      logger?.warn(
        { eventName: "notification.lease_lost", jobId: job.id },
        "Notification needs reconciliation",
      );
  } catch (error) {
    const reason = ["provider_rejected", "delivery_configuration_changed", "invalid_provider_response", "legacy_cc_review_required"].includes(error?.message) ? error.message : "delivery_failed";
    await outbox.fail(job, reason);
    logger?.warn(
      { eventName: "notification.failed", jobId: job.id, reason },
      "Notification will follow bounded retry policy",
    );
  }
  return true;
}
