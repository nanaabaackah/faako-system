import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { hasPermission } from "../auth/permissions.js";
import { overpaymentNoticeTemplate } from "../notifications/enquiry-template.js";
import { activeTransactionalCopy } from "../notifications/transactional-templates.js";
import { TravelPlanPayments } from "./payments.js";
import { TravelPlanError } from "./schema.js";

// Owner decisions, 29 December 2026: the client is the contact on the
// enquiry the pack came from; only an Owner or Superadmin sends it, only while
// credit is unresolved, with the questionnaire invitation limits. Never sent
// automatically.
export const NOTICE_COOLDOWN_MINUTES = 10;
export const NOTICES_PER_PLAN_PER_DAY = 3;
export const NOTICES_PER_DAY = 30;
export const NOTICE_TEMPLATE = "overpayment-client";
const testMailbox = "testing@travelwitheasegh.com";
const email = z.string().email().max(254);
const digits = currency => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
export const formatMoney = (minor, currency) => new Intl.NumberFormat("en-GH", { style: "currency", currency }).format(Number(minor) / 10 ** digits(currency));

const failure = (status, code, message) => new TravelPlanError(status, code, message);
const conflict = message => failure(409, "conflict", message);

// The pack and the client it would go to. Anonymised records never send.
async function context(db, organisationId, reference, lock = "") {
  return (await db.query(`SELECT p.id,p.stage,p.archived_at,p.anonymised_at,p.destination,p.start_date::text AS start_date,p.end_date::text AS end_date,
      e.contact->>'name' AS client_name,e.contact->>'email' AS client_email,e.anonymised_at AS enquiry_anonymised_at
    FROM twe.travel_plans p LEFT JOIN twe.enquiries e ON e.organisation_id=p.organisation_id AND e.id=p.source_enquiry_id AND p.source_kind='enquiry'
    WHERE p.organisation_id=$1 AND p.reference=$2 ${lock}`, [organisationId, reference])).rows[0];
}

async function sendLimits(db, organisationId, environment, planId) {
  return (await db.query(`SELECT
      count(*) FILTER (WHERE plan_id=$3 AND created_at>now()-make_interval(mins=>$4))::int AS recent,
      count(*) FILTER (WHERE plan_id=$3)::int AS plan_today,
      count(*)::int AS today
    FROM twe.overpayment_notices WHERE organisation_id=$1 AND environment=$2 AND created_at>now()-interval '24 hours'`,
  [organisationId, environment, planId, NOTICE_COOLDOWN_MINUTES])).rows[0];
}

const hasClient = plan => !plan.enquiry_anonymised_at && email.safeParse(plan.client_email).success;

// Why a send is refused, or null. The panel shows the same reason.
function sendBlocker(plan, summary, limits) {
  if (plan.archived_at) return conflict("Restore this travel pack before emailing the client.");
  if (plan.stage !== "pack") return conflict("Credit emails are for travel packs.");
  if (!hasClient(plan)) return conflict("This pack has no enquiry contact with an email address.");
  if (!(summary.overpaidMinor > 0)) return conflict("There is no unresolved credit to tell the client about.");
  if (limits.recent) return failure(429, "rate_limited", `The credit email was sent in the last ${NOTICE_COOLDOWN_MINUTES} minutes. Wait before sending it again.`);
  if (limits.plan_today >= NOTICES_PER_PLAN_PER_DAY) return failure(429, "rate_limited", `The credit email can be sent ${NOTICES_PER_PLAN_PER_DAY} times a day for one pack. Try again tomorrow.`);
  if (limits.today >= NOTICES_PER_DAY) return failure(429, "rate_limited", "Today's credit email limit has been reached. Try again tomorrow.");
  return null;
}

const view = row => ({
  id: row.id, sentAt: row.created_at, sentBy: row.sent_by_name || "Staff member", currency: row.currency,
  creditMinor: Number(row.credit_minor), deliveryStatus: row.delivery_status, emailStatus: row.email_status || null,
});

export class OverpaymentNotices {
  constructor(pool, organisationId, environment) {
    Object.assign(this, { pool, organisationId, environment, payments: new TravelPlanPayments(pool, organisationId) });
  }

  assertSender(actor) {
    if (!hasPermission(actor, "plans.approve", this.organisationId)) throw failure(403, "permission_error", "Only an Owner or Superadmin can email the client about credit.");
  }

  async list(reference, actor) {
    const plan = await context(this.pool, this.organisationId, reference);
    if (!plan || plan.anonymised_at) throw failure(404, "not_found", "Travel plan not found.");
    const { rows } = await this.pool.query(`SELECT n.*,m.status AS email_status,
        nullif(trim(coalesce(sp.preferred_name,sp.first_name,'')||' '||coalesce(sp.last_name,'')),'') AS sent_by_name
      FROM twe.overpayment_notices n JOIN twe.communication_messages m ON m.organisation_id=n.organisation_id AND m.id=n.message_id
      LEFT JOIN twe.staff_profiles sp ON sp.organisation_id=n.organisation_id AND sp.user_id=n.sent_by
      WHERE n.organisation_id=$1 AND n.environment=$2 AND n.plan_id=$3 ORDER BY n.created_at DESC LIMIT 20`,
    [this.organisationId, this.environment, plan.id]);
    let blocked = null;
    if (!hasPermission(actor, "plans.approve", this.organisationId)) blocked = failure(403, "permission_error", "Only an Owner or Superadmin can email the client about credit.");
    else if (plan.stage === "pack") {
      const { summary } = await this.payments.state(this.pool, plan.id);
      blocked = sendBlocker(plan, summary, await sendLimits(this.pool, this.organisationId, this.environment, plan.id));
    } else blocked = sendBlocker(plan, {}, {});
    return {
      canSend: !blocked, unavailableReason: blocked?.message || null,
      // Staff see who it goes to before pressing send.
      recipient: hasClient(plan) ? { name: plan.client_name || null, email: plan.client_email } : null,
      items: rows.map(view),
    };
  }

  async send(reference, idempotencyKey, actor, requestId) {
    this.assertSender(actor);
    return transaction(this.pool, async client => {
      // One sender at a time per business, so the daily limits can't be raced.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`twe-overpayment-notices:${this.organisationId}`]);
      const replay = (await client.query(`SELECT n.*,m.status AS email_status,p.reference FROM twe.overpayment_notices n
        JOIN twe.communication_messages m ON m.organisation_id=n.organisation_id AND m.id=n.message_id
        JOIN twe.travel_plans p ON p.organisation_id=n.organisation_id AND p.id=n.plan_id
        WHERE n.organisation_id=$1 AND n.id=$2`, [this.organisationId, idempotencyKey])).rows[0];
      if (replay) {
        if (replay.reference !== reference) throw conflict("This send reference was already used. Refresh and try again.");
        return { notice: view(replay), replayed: true };
      }
      const plan = await context(client, this.organisationId, reference, "FOR UPDATE OF p");
      if (!plan || plan.anonymised_at) throw failure(404, "not_found", "Travel plan not found.");
      const { summary } = await this.payments.state(client, plan.id);
      const blocked = sendBlocker(plan, summary, await sendLimits(client, this.organisationId, this.environment, plan.id));
      if (blocked) throw blocked;
      const copy = await activeTransactionalCopy(client, this.organisationId, NOTICE_TEMPLATE);
      const money = value => formatMoney(value, summary.currency);
      const { subject } = overpaymentNoticeTemplate({ staging: this.environment !== "production", name: plan.client_name || "", destination: plan.destination || "",
        paid: money(summary.paidMinor), credit: money(summary.overpaidMinor), fee: money(summary.feeMinor), copy });
      const messageId = randomUUID();
      await client.query(`INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,recipient_name,template_key,subject)
        VALUES($1,$2,$3,'travel_plan',$4,$5,$6,$7,$8)`, [messageId, this.organisationId, this.environment, plan.id,
        plan.client_email, plan.client_name || null, NOTICE_TEMPLATE, subject.slice(0, 300)]);
      const { rows } = await client.query(`INSERT INTO twe.overpayment_notices
          (id,organisation_id,environment,plan_id,message_id,currency,fee_minor,paid_minor,credit_minor,sent_by,request_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [idempotencyKey, this.organisationId, this.environment, plan.id, messageId, summary.currency, summary.feeMinor, summary.paidMinor, summary.overpaidMinor, actor.id, requestId]);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "travel_plan.overpayment_notice_sent", recordId: plan.id, requestId });
      return { notice: view({ ...rows[0], email_status: "queued" }), replayed: false };
    });
  }
}

// Delivery, as for questionnaire invitations: each send is claimed, sent once
// under a stable provider key and reconciled with its communication message.
export class OverpaymentNoticeOutbox {
  constructor(pool, organisationId, config) {
    Object.assign(this, { pool, organisationId, config, payments: new TravelPlanPayments(pool, organisationId) });
  }

  async claim() {
    return transaction(this.pool, async client => (await client.query(`WITH candidate AS (
        SELECT id FROM twe.overpayment_notices WHERE organisation_id=$1 AND environment=$2 AND attempts<5
          AND (first_attempt_at IS NULL OR first_attempt_at>now()-interval '23 hours')
          AND ((delivery_status='pending' AND available_at<=now()) OR (delivery_status='processing' AND lease_until<=now()))
        ORDER BY available_at,created_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
      UPDATE twe.overpayment_notices o SET delivery_status='processing',attempts=attempts+1,lease_token=$3,lease_until=now()+interval '1 minute',
        first_attempt_at=COALESCE(first_attempt_at,now())
      FROM candidate c WHERE o.id=c.id RETURNING o.*`, [this.organisationId, this.config.environment, randomUUID()])).rows[0]);
  }

  payload(job, plan, copy) {
    const production = this.config.environment === "production";
    const money = value => formatMoney(value, job.currency);
    return { from: this.config.from, to: [production ? plan.client_email : testMailbox],
      ...overpaymentNoticeTemplate({ staging: !production, name: plan.client_name || "", destination: plan.destination || "",
        startDate: plan.start_date, endDate: plan.end_date,
        paid: money(job.paid_minor), credit: money(job.credit_minor), fee: money(job.fee_minor), copy }) };
  }

  async dispatch(job, sender) {
    return transaction(this.pool, async client => {
      const leased = (await client.query(`SELECT o.*,m.provider_id FROM twe.overpayment_notices o JOIN twe.communication_messages m ON m.organisation_id=o.organisation_id AND m.id=o.message_id
        WHERE o.organisation_id=$1 AND o.id=$2 AND o.lease_token=$3 AND o.delivery_status='processing' AND o.lease_until>now() FOR UPDATE OF o`,
      [this.organisationId, job.id, job.lease_token])).rows[0];
      if (!leased) throw new Error("delivery_lease_lost");
      if (leased.provider_id) return;
      const plan = (await client.query(`SELECT p.id,p.anonymised_at,p.destination,p.start_date::text AS start_date,p.end_date::text AS end_date,
          e.contact->>'name' AS client_name,e.contact->>'email' AS client_email,e.anonymised_at AS enquiry_anonymised_at
        FROM twe.travel_plans p LEFT JOIN twe.enquiries e ON e.organisation_id=p.organisation_id AND e.id=p.source_enquiry_id AND p.source_kind='enquiry'
        WHERE p.organisation_id=$1 AND p.id=$2 FOR SHARE OF p`, [this.organisationId, job.plan_id])).rows[0];
      // Never sends if the client details went, or the credit changed since
      // staff pressed send, so the email can't state an amount that is wrong.
      const { summary } = plan ? await this.payments.state(client, plan.id) : { summary: null };
      if (!plan || plan.anonymised_at || !hasClient(plan) || summary.currency !== job.currency
        || summary.overpaidMinor !== Number(job.credit_minor) || summary.paidMinor !== Number(job.paid_minor)) throw new Error("overpayment_notice_blocked");
      const copy = await activeTransactionalCopy(client, this.organisationId, NOTICE_TEMPLATE);
      const providerId = await sender.sendMessage(this.payload(job, plan, copy), `twe-${this.config.environment}-overpayment-notice-${job.message_id}`);
      const result = await client.query(`UPDATE twe.communication_messages SET provider_id=$3,status=CASE WHEN status='queued' THEN 'sent' ELSE status END,updated_at=now(),
          status_updated_at=CASE WHEN status='queued' THEN now() ELSE status_updated_at END
        WHERE organisation_id=$1 AND id=$2 AND (provider_id IS NULL OR provider_id=$3)`, [this.organisationId, job.message_id, providerId]);
      if (result.rowCount !== 1) throw new Error("provider_reconciliation_required");
    });
  }

  async finish(job) {
    await this.pool.query("UPDATE twe.overpayment_notices SET delivery_status='sent',lease_token=NULL,lease_until=NULL,last_error_code=NULL WHERE organisation_id=$1 AND id=$2 AND lease_token=$3",
      [this.organisationId, job.id, job.lease_token]);
  }

  async fail(job, blocked = false, code = "delivery_failed") {
    await transaction(this.pool, async client => {
      const { rows } = await client.query(`UPDATE twe.overpayment_notices SET delivery_status=CASE WHEN $4 THEN 'cancelled' WHEN attempts>=5 OR first_attempt_at<now()-interval '23 hours' THEN 'failed' ELSE 'pending' END,
          available_at=now()+interval '1 minute'*power(2,attempts),lease_token=NULL,lease_until=NULL,last_error_code=$5
        WHERE organisation_id=$1 AND id=$2 AND lease_token=$3 RETURNING delivery_status`, [this.organisationId, job.id, job.lease_token, blocked, code.slice(0, 120)]);
      if (rows[0] && rows[0].delivery_status !== "pending") await client.query(`UPDATE twe.communication_messages SET status='failed',last_error_code=$3,updated_at=now(),status_updated_at=now()
        WHERE organisation_id=$1 AND id=$2 AND status='queued'`, [this.organisationId, job.message_id, blocked ? "not_sent" : code.slice(0, 120)]);
    });
  }

  async expire() {
    await this.pool.query(`UPDATE twe.overpayment_notices SET delivery_status='failed',lease_token=NULL,lease_until=NULL,last_error_code='delivery_window_closed'
      WHERE organisation_id=$1 AND environment=$2 AND delivery_status IN ('pending','processing') AND (lease_until IS NULL OR lease_until<=now())
        AND (attempts>=5 OR first_attempt_at<now()-interval '23 hours')`, [this.organisationId, this.config.environment]);
  }
}

// No amounts or addresses in the log line, only the job id.
export async function deliverOneOverpaymentNotice(outbox, sender, logger) {
  const job = await outbox.claim();
  if (!job) return false;
  try {
    await outbox.dispatch(job, sender);
    await outbox.finish(job);
  } catch (error) {
    const blocked = error?.message === "overpayment_notice_blocked";
    await outbox.fail(job, blocked, blocked ? "not_sent" : "delivery_failed");
    if (!blocked) logger?.warn({ eventName: "overpayment_notice.delivery_failed", jobId: job.id }, "Credit email delivery requires review or retry");
  }
  return true;
}
