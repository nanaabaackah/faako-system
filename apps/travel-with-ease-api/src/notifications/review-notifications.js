import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db/database.js";
import { reviewNotificationTemplate } from "./enquiry-template.js";

export const testMailbox = "testing@travelwitheasegh.com";
const email = z.string().email().max(254);
const headings = Object.freeze({ review_requested: "Review requested", approved: "Review approved", returned: "Returned for correction",
  client_accepted: "Proposal accepted", client_declined: "Proposal declined", client_changes_requested: "Changes requested" });
// Client words and names stay in the workspace; the email only says what happened.
const clientResponses = Object.freeze({ client_accepted: "A client accepted proposal", client_declined: "A client declined proposal", client_changes_requested: "A client asked for changes to proposal" });

export async function enqueueReviewNotification(client, { organisationId, recordType, recordId, eventType, recipientId = null }) {
  // Queue the intended active staff identities, not arbitrary request addresses.
  await client.query(
    `INSERT INTO twe.review_notification_outbox(id,organisation_id,environment,record_type,record_id,event_type,recipient_id)
     SELECT gen_random_uuid(),u.organisation_id,e.environment,$2,$3,$4,u.id
     FROM twe.staff_users u JOIN twe.environment_identity e ON e.organisation_id=u.organisation_id AND e.singleton=true
     WHERE u.organisation_id=$1 AND u.active
       AND (($4 NOT IN ('approved','returned') AND u.role IN ('owner','platform_admin'))
         OR ($4 IN ('approved','returned') AND u.id=$5 AND u.role='editor'))`,
    [organisationId,recordType,recordId,eventType,recipientId]);
}

export function reviewNotificationPayload(config, job, verifiedEmail) {
  if (job.environment !== config.environment || !["development","test","staging","production"].includes(config.environment) ||
      !["enquiry","travel_plan"].includes(job.record_type) || !z.string().uuid().safeParse(job.record_id).success ||
      !Object.hasOwn(headings,job.event_type)) throw new Error("delivery_configuration_changed");
  if (config.environment === "production" && !email.safeParse(verifiedEmail).success) throw new Error("recipient_unverified");
  const url = new URL("/",config.portalOrigin);
  url.searchParams.set("section",job.record_type === "enquiry" ? "enquiries" : "plans");
  if (job.record_type === "enquiry") url.searchParams.set("enquiryId",job.record_id);
  const reference = job.record_type === "enquiry" ? job.record_id.slice(0,8).toUpperCase() : "TP-" + job.record_id.replaceAll("-","").slice(0,12).toUpperCase();
  if (job.record_type === "travel_plan") url.searchParams.set("plan",reference);
  const label = job.record_type === "enquiry" ? "Enquiry correction" : "Travel plan";
  return {
    from: config.from, to: [config.environment === "production" ? verifiedEmail : testMailbox],
    ...reviewNotificationTemplate({ heading: headings[job.event_type], message: Object.hasOwn(clientResponses,job.event_type)
      ? clientResponses[job.event_type] + " " + reference + ". Open it to read their response."
      : label + " " + reference + ". Sign in to the staff workspace to view the latest status.", ctaUrl: url.href, staging: config.environment !== "production" }),
  };
}

export class ReviewNotificationOutbox {
  constructor(pool, organisationId, config) { Object.assign(this,{pool,organisationId,config}); }
  async recipient(client,job) {
    const {rows} = await client.query(
      `SELECT u.id,coalesce(u.notification_email,identity.invited_email) AS email FROM twe.staff_users u
       LEFT JOIN LATERAL (
         SELECT i.invited_email FROM twe.staff_invitations i
         WHERE i.organisation_id=u.organisation_id AND i.environment=$2 AND i.issuer=u.issuer
           AND i.subject=u.subject AND i.audience IS NOT DISTINCT FROM u.access_audience
           AND i.accepted_at IS NOT NULL AND i.invited_email IS NOT NULL
         ORDER BY i.accepted_at DESC LIMIT 1
       ) identity ON true
       WHERE u.organisation_id=$1 AND u.id=$3 AND u.active
         AND (($4 NOT IN ('approved','returned') AND u.role IN ('owner','platform_admin'))
           OR ($4 IN ('approved','returned') AND u.role='editor'))`,
      [this.organisationId,this.config.environment,job.recipient_id,job.event_type]);
    return rows[0];
  }
  async claim() {
    return transaction(this.pool,async client=>{
      await client.query(
        `UPDATE twe.review_notification_outbox SET status='failed',last_error='retry_window_expired',delivery_payload=NULL,lease_token=NULL,lease_until=NULL
         WHERE organisation_id=$1 AND environment=$2 AND status IN ('pending','processing')
           AND (lease_until IS NULL OR lease_until<=now()) AND (attempts>=5 OR first_attempt_at<now()-interval '23 hours')`,
        [this.organisationId,this.config.environment]);
      const {rows}=await client.query(
        `WITH candidate AS (SELECT id FROM twe.review_notification_outbox
          WHERE organisation_id=$1 AND environment=$2 AND ((status='pending' AND available_at<=now()) OR (status='processing' AND lease_until<=now()))
          ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
         UPDATE twe.review_notification_outbox o SET status='processing',attempts=attempts+1,lease_token=$3,lease_until=now()+interval '1 minute',
         first_attempt_at=COALESCE(first_attempt_at,now()) FROM candidate c WHERE o.id=c.id RETURNING o.*`,
        [this.organisationId,this.config.environment,randomUUID()]);
      const job=rows[0];
      if (!job) return undefined;
      const recipient=await this.recipient(client,job);
      try {
        if (!recipient) throw new Error("recipient_unavailable");
        const payload=reviewNotificationPayload(this.config,job,recipient.email);
        if (job.delivery_payload && job.delivery_payload.to[0]!==payload.to[0]) throw new Error("recipient_changed");
        if (!job.delivery_payload) {
          job.delivery_payload=payload;
          await client.query("UPDATE twe.review_notification_outbox SET delivery_payload=$3 WHERE organisation_id=$1 AND id=$2",
            [this.organisationId,job.id,payload]);
        }
      } catch(error) {
        const reason=["recipient_unavailable","recipient_unverified","recipient_changed"].includes(error.message)?error.message:"delivery_configuration_changed";
        await client.query("UPDATE twe.review_notification_outbox SET status='failed',last_error=$3,delivery_payload=NULL,lease_token=NULL,lease_until=NULL WHERE organisation_id=$1 AND id=$2",
          [this.organisationId,job.id,reason]);
        return undefined;
      }
      return job;
    });
  }
  async finish(job,providerId) {
    return transaction(this.pool,async client=>{
      const changed=await client.query(
        `UPDATE twe.review_notification_outbox SET status='sent',provider_id=$4,delivery_payload=NULL,lease_token=NULL,lease_until=NULL,last_error=NULL,resolved_at=now()
         WHERE organisation_id=$1 AND id=$2 AND status='processing' AND lease_token=$3`,
        [this.organisationId,job.id,job.lease_token,providerId]);
      if (changed.rowCount!==1) return false;
      await client.query(
        `INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,template_key,subject,status,provider_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,'sent',$9)
         ON CONFLICT(environment,provider_id) WHERE provider_id IS NOT NULL DO NOTHING`,
        [randomUUID(),this.organisationId,this.config.environment,job.record_type,job.record_id,job.delivery_payload.to[0],"staff-review-"+job.event_type,job.delivery_payload.subject,providerId]);
      return true;
    });
  }
  async fail(job) {
    await this.pool.query(
      `UPDATE twe.review_notification_outbox SET status=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,
       available_at=now()+interval '1 minute'*power(2,attempts),delivery_payload=CASE WHEN attempts>=5 THEN NULL ELSE delivery_payload END,
       lease_token=NULL,lease_until=NULL,last_error='delivery_failed'
       WHERE organisation_id=$1 AND id=$2 AND status='processing' AND lease_token=$3`,
      [this.organisationId,job.id,job.lease_token]);
  }
}

export async function deliverOneReviewNotification(outbox,sender,logger) {
  const job=await outbox.claim();
  if (!job) return false;
  try {
    const recipient=await outbox.recipient(outbox.pool,job);
    if (!recipient) throw new Error("recipient_unavailable");
    const expected=reviewNotificationPayload(outbox.config,job,recipient.email);
    const {from,to,subject,text,html}=job.delivery_payload;
    if (to?.length!==1 || to[0]!==expected.to[0]) throw new Error("delivery_configuration_changed");
    const providerId=await sender.sendMessage({from,to,subject,text,html},"twe-"+job.environment+"-review-"+job.id);
    if (!(await outbox.finish(job,providerId))) logger?.warn({eventName:"review_notification.lease_lost",jobId:job.id},"Review notification requires reconciliation");
  } catch {
    await outbox.fail(job);
    logger?.warn({eventName:"review_notification.failed",jobId:job.id},"Review notification follows bounded retry policy");
  }
  return true;
}
