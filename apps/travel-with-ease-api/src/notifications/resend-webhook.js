import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Router, raw } from "express";
import { z } from "zod";
import { transaction } from "../db/database.js";
import { requestFailureFields } from "../security/safe-error-log.js";

const eventTypes = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delayed",
  "email.bounced": "bounced",
  "email.failed": "failed",
  "email.suppressed": "suppressed",
  "email.complained": "complained",
};
const payloadSchema = z.object({
  type: z.string().min(1).max(120),
  created_at: z.string().datetime({ offset: true }),
  data: z.object({
    email_id: z.string().min(1).max(200),
    error: z.object({ code: z.string().max(120).optional(), message: z.string().max(1000).optional() }).optional(),
    bounce: z.object({ message: z.string().max(1000).optional() }).optional(),
  }).passthrough(),
}).passthrough();

// How long Resend is asked to retry an event whose email we haven't recorded
// yet. The worker saves the provider's email ID within seconds of sending, so
// an event still unmatched after this is acknowledged and recorded instead.
export const UNMATCHED_RETRY_WINDOW_MS = 15 * 60_000;

export function readResendWebhookSecret(env = process.env) {
  const value = String(env.TWE_RESEND_WEBHOOK_SECRET || "").trim();
  if (!value) return null;
  if (!/^whsec_[A-Za-z0-9+/=_-]{20,}$/.test(value)) throw new Error("Invalid Resend webhook configuration.");
  return value;
}

function verify({ body, id, timestamp, signature, secret, now = Date.now() }) {
  if (!Buffer.isBuffer(body) || !/^[A-Za-z0-9_-]{1,200}$/.test(id || "") || !/^\d{10}$/.test(timestamp || "")) return false;
  if (Math.abs(now - Number(timestamp) * 1000) > 5 * 60_000) return false;
  const key = Buffer.from(secret.slice("whsec_".length).replaceAll("-", "+").replaceAll("_", "/"), "base64");
  if (key.length < 16) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.`).update(body).digest();
  return String(signature || "").split(/\s+/).some(part => {
    const [version, encoded, extra] = part.split(",");
    if (version !== "v1" || !encoded || extra) return false;
    let candidate;
    try { candidate = Buffer.from(encoded, "base64"); } catch { return false; }
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  });
}

function failureDetails(data) {
  const code = data.error?.code;
  const detail = data.error?.message || data.bounce?.message;
  return { ...(code ? { code } : {}), ...(detail ? { detail } : {}) };
}

export class ResendDeliveryEvents {
  constructor(pool, organisationId, environment) {
    this.pool = pool;
    this.organisationId = z.string().uuid().parse(organisationId);
    this.environment = z.enum(["development", "test", "staging", "production"]).parse(environment);
  }
  async record(providerEventId, payload) {
    const status = eventTypes[payload.type];
    const occurredAt = new Date(payload.created_at);
    const details = failureDetails(payload.data);
    return transaction(this.pool, async client => {
      const message = await client.query(
        `SELECT id,status,status_updated_at FROM twe.communication_messages
         WHERE organisation_id=$1 AND environment=$2 AND provider_id=$3 FOR UPDATE`,
        [this.organisationId, this.environment, payload.data.email_id],
      );
      if (!message.rows.length) return { matched: false, duplicate: false };
      const inserted = await client.query(
        `INSERT INTO twe.communication_delivery_events
           (id,organisation_id,message_id,provider_event_id,event_type,occurred_at,details)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (provider_event_id) DO NOTHING RETURNING id`,
        [randomUUID(), this.organisationId, message.rows[0].id, providerEventId, status, occurredAt, details],
      );
      if (!inserted.rowCount) return { matched: true, duplicate: true };
      const reduced = await client.query(
        `SELECT event_type,occurred_at,details FROM twe.communication_delivery_events
         WHERE organisation_id=$1 AND message_id=$2
         ORDER BY occurred_at DESC,
           CASE event_type WHEN 'complained' THEN 7 WHEN 'bounced' THEN 6
             WHEN 'failed' THEN 5 WHEN 'suppressed' THEN 4 WHEN 'delivered' THEN 3
             WHEN 'delayed' THEN 2 ELSE 1 END DESC,
           received_at DESC LIMIT 1`,
        [this.organisationId, message.rows[0].id],
      );
      const latest = reduced.rows[0];
      await client.query(
        `UPDATE twe.communication_messages
         SET status=$3,status_updated_at=$4,updated_at=now(),
             last_error_code=$5,last_error_detail=$6
         WHERE organisation_id=$1 AND id=$2`,
        [this.organisationId, message.rows[0].id, latest.event_type, latest.occurred_at,
          latest.details?.code || null, latest.details?.detail || null],
      );
      return { matched: true, duplicate: false };
    });
  }
  // Notes an event with no matching email: each retry counts, and the last
  // one is marked acknowledged. Stores identifiers and times only.
  async unrecorded(providerEventId, payload, acknowledged) {
    await this.pool.query(
      `INSERT INTO twe.webhook_unrecorded_events
         (organisation_id,environment,provider,provider_event_id,provider_message_id,event_type,event_created_at,acknowledged_at)
       VALUES ($1,$2,'resend',$3,$4,$5,$6,CASE WHEN $7 THEN now() END)
       ON CONFLICT (organisation_id,environment,provider,provider_event_id) DO UPDATE
         SET attempts=twe.webhook_unrecorded_events.attempts+1,last_seen_at=now(),
             acknowledged_at=COALESCE(twe.webhook_unrecorded_events.acknowledged_at,EXCLUDED.acknowledged_at)`,
      [this.organisationId, this.environment, providerEventId, payload.data.email_id, payload.type, new Date(payload.created_at), acknowledged === true],
    );
  }
}

export function resendWebhookRoutes({ secret, delivery, logger, clock = Date.now }) {
  if (!secret || !delivery) throw new Error("Resend webhook requires signing and delivery configuration.");
  const router = Router();
  router.post("/", raw({ type: "application/json", limit: "64kb", inflate: false }), async (req, res) => {
    const id = req.get("svix-id") || "";
    if (!verify({ body: req.body, id, timestamp: req.get("svix-timestamp") || "", signature: req.get("svix-signature") || "", secret, now: clock() })) {
      return res.sendStatus(401);
    }
    let parsed;
    try { parsed = payloadSchema.safeParse(JSON.parse(req.body.toString("utf8"))); }
    catch { return res.sendStatus(400); }
    if (!parsed.success) return res.sendStatus(400);
    if (!eventTypes[parsed.data.type]) {
      logger?.warn?.({ eventName: "resend.webhook_unsupported", providerEventId: id }, "Resend event type is outside the delivery allowlist");
      return res.sendStatus(204);
    }
    try {
      const result = await delivery.record(id, parsed.data);
      if (!result.matched) {
        // The provider can deliver email.sent before the worker commits the
        // returned email ID. Retries close that race for a short window; after
        // it the event is acknowledged so Resend stops retrying, and kept.
        const waiting = clock() - Date.parse(parsed.data.created_at) < UNMATCHED_RETRY_WINDOW_MS;
        await delivery.unrecorded(id, parsed.data, !waiting);
        if (waiting) {
          logger?.warn?.({ eventName: "resend.webhook_unmatched", providerEventId: id }, "Resend event is waiting for its communication message");
          return res.sendStatus(503);
        }
        logger?.warn?.({ eventName: "resend.webhook_unrecorded", providerEventId: id }, "Resend event acknowledged without a matching message");
        return res.sendStatus(204);
      }
      return res.sendStatus(204);
    } catch (error) {
      logger?.error?.({ ...requestFailureFields(req, error), eventName: "resend.webhook_failed", providerEventId: id }, "Resend event could not be recorded");
      return res.sendStatus(503);
    }
  });
  return router;
}
