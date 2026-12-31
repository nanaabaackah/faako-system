import { randomUUID } from "node:crypto";
import { transaction } from "../db/database.js";
import { TravelPlanPayments } from "./payments.js";
import { createPackCapabilities } from "./pack-capabilities.js";
import { readProposalLinkConfig } from "./proposal-capabilities.js";
import { travelPackDeliveryTemplate } from "../notifications/enquiry-template.js";
import { readNotificationConfig } from "../notifications/resend.js";
import { visiblePackDocuments } from "./pack-documents.js";
import { activeTransactionalCopy } from "../notifications/transactional-templates.js";

// Travel Pack emails and client links, on staging and production only.
// Production sends to the pack's recipients; staging sends every email to the
// test mailbox and also needs the explicit acceptance switch.
const packEnvironments=["staging","production"];
export function readPackDeliveryConfig(env=process.env) {
  if (!packEnvironments.includes(env.APP_ENV) || env.TWE_PACK_DELIVERY_ENABLED !== "true" || env.TWE_PACK_CLIENT_ENABLED !== "true") return null;
  if (env.APP_ENV==="staging" && env.TWE_PACK_STAGING_ACCEPTANCE_ENABLED !== "true") return null;
  const config=readProposalLinkConfig(env);
  const notification=readNotificationConfig(env);
  if (!config || !notification || config.environment!==env.APP_ENV || notification.environment!==env.APP_ENV) throw new Error("Travel pack delivery configuration is incomplete.");
  return config;
}
export function packPayload(config,share,capabilities,staff=false,copy=undefined) {
  if (config.environment!==share.environment) throw new Error("delivery_configuration_changed");
  const origin=config.environment==="production"?"https://travelwitheasegh.com":"https://staging.travelwitheasegh.com";
  const url=staff?new URL("/",config.portalOrigin):new URL("/travel-pack",origin);
  if (staff) url.searchParams.set("section","plans");
  else url.hash="access="+capabilities.issueLink(share);
  const lastDay=new Date(new Date(share.expires_at).getTime()-1000);
  const accessUntil=new Intl.DateTimeFormat("en-GH",{dateStyle:"long",timeZone:"UTC"}).format(lastDay);
  const to=config.environment==="production"?(staff?"notifications@travelwitheasegh.com":share.recipient_email):"testing@travelwitheasegh.com";
  return {from:config.from,to:[to],...travelPackDeliveryTemplate({staff,url:url.href,accessUntil,staging:config.environment!=="production",name:share.recipient_name||"",destination:share.destination,startDate:share.start_date,endDate:share.trip_end_date,updated:Boolean(share.updated),...(copy?{copy}:{})})};
}
export function canDispatchPack(plan,summary,share,now=Date.now()) {
  return Boolean(plan && share && plan.stage==="pack" && ["approved","delivered"].includes(plan.status) && !plan.archived_at && plan.approved_revision_id===share.revision_id && summary?.fullyPaid && !share.revoked_at && new Date(share.expires_at).getTime()>now);
}
export class TravelPackOutbox {
  constructor(pool,organisationId,config,capabilities) { Object.assign(this,{pool,organisationId,config,capabilities}); }
  async claim() {
    return transaction(this.pool,async client=>{
      const {rows}=await client.query(`WITH candidate AS (
        SELECT s.id FROM twe.travel_pack_shares s JOIN twe.travel_plans p ON p.organisation_id=s.organisation_id AND p.id=s.plan_id
        WHERE s.organisation_id=$1 AND s.environment=$2 AND s.revoked_at IS NULL AND s.expires_at>now() AND s.attempts<5
          AND (s.first_attempt_at IS NULL OR s.first_attempt_at>now()-interval '23 hours')
          AND p.stage='pack' AND p.status IN ('approved','delivered') AND p.approved_revision_id=s.revision_id AND p.archived_at IS NULL
          AND ((s.delivery_status='pending' AND s.available_at<=now()) OR (s.delivery_status='processing' AND s.lease_until<=now()))
        ORDER BY s.created_at,s.id FOR UPDATE OF s SKIP LOCKED LIMIT 1)
        UPDATE twe.travel_pack_shares s SET delivery_status='processing',attempts=attempts+1,lease_token=$3,lease_until=now()+interval '1 minute',first_attempt_at=COALESCE(first_attempt_at,now())
        FROM candidate c WHERE s.id=c.id RETURNING s.*`,[this.organisationId,this.config.environment,randomUUID()]);
      return rows[0];
    });
  }
  async dispatch(job,sender,staff=false) {
    return transaction(this.pool,async client=>{
      // Serialize dispatch with plan and ledger mutations. Provider request is bounded.
      const plan=(await client.query("SELECT id,stage,status,approved_revision_id,archived_at,destination,start_date::text AS start_date FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2 FOR UPDATE",[this.organisationId,job.plan_id])).rows[0];
      if (!plan) throw new Error("pack_delivery_blocked");
      const share=(await client.query(`SELECT s.*,s.trip_end_date::text AS trip_end_date,c.provider_id AS client_provider_id,m.provider_id AS staff_provider_id
        FROM twe.travel_pack_shares s JOIN twe.communication_messages c ON c.organisation_id=s.organisation_id AND c.id=s.client_message_id
        JOIN twe.communication_messages m ON m.organisation_id=s.organisation_id AND m.id=s.staff_message_id
        WHERE s.organisation_id=$1 AND s.environment=$2 AND s.id=$3 AND s.plan_id=$4 AND s.lease_token=$5 AND s.delivery_status='processing' AND s.lease_until>now() FOR UPDATE OF s`,[this.organisationId,this.config.environment,job.id,job.plan_id,job.lease_token])).rows[0];
      if (!share) throw new Error("delivery_lease_lost");
      const {summary}=await new TravelPlanPayments(this.pool,this.organisationId).state(client,plan.id);
      if (!canDispatchPack(plan,summary,share)) throw new Error("pack_delivery_blocked");
      // Recheck the pinned revision at the transport boundary. Until secure
      // attachment acceptance is complete, never dispatch a pack with documents.
      const revision=(await client.query("SELECT body,created_at FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
      if (!revision || visiblePackDocuments(revision.body).length) throw new Error("pack_delivery_blocked");
      if (staff && !share.client_provider_id) throw new Error("client_delivery_unconfirmed");
      const messageId=staff?share.staff_message_id:share.client_message_id;
      const provider=staff?share.staff_provider_id:share.client_provider_id;
      if (!provider) {
        const copy=staff?undefined:await activeTransactionalCopy(client,this.organisationId,"travel-pack-client");
        const providerId=await sender.sendMessage(packPayload(this.config,{...share,destination:plan.destination,start_date:plan.start_date,updated:new Date(revision.created_at)>new Date(share.created_at)},this.capabilities,staff,copy),"twe-"+share.environment+"-pack-"+messageId);
        const result=await client.query("UPDATE twe.communication_messages SET provider_id=$3,status=CASE WHEN status='queued' THEN 'sent' ELSE status END,updated_at=now(),status_updated_at=CASE WHEN status='queued' THEN now() ELSE status_updated_at END WHERE organisation_id=$1 AND id=$2 AND (provider_id IS NULL OR provider_id=$3)",[this.organisationId,messageId,providerId]);
        if (result.rowCount!==1) throw new Error("provider_reconciliation_required");
      }
      if(!staff)await client.query("UPDATE twe.travel_pack_shares SET first_sent_at=COALESCE(first_sent_at,now()) WHERE organisation_id=$1 AND id=$2",[this.organisationId,share.id]);
      if (!staff && plan.status==="approved") {
        const remaining=await client.query(`SELECT 1 FROM twe.travel_pack_shares s JOIN twe.communication_messages m ON m.organisation_id=s.organisation_id AND m.id=s.client_message_id
          WHERE s.organisation_id=$1 AND s.plan_id=$2 AND s.revision_id=$3 AND s.environment=$4 AND s.revoked_at IS NULL AND s.first_sent_at IS NULL LIMIT 1`,[this.organisationId,plan.id,share.revision_id,this.config.environment]);
        if (!remaining.rowCount) {
          await client.query("UPDATE twe.travel_plans SET status='delivered',updated_at=now(),updated_by=$3 WHERE organisation_id=$1 AND id=$2",[this.organisationId,plan.id,share.created_by]);
          await client.query("INSERT INTO twe.travel_plan_transitions(id,organisation_id,plan_id,from_stage,to_stage,from_status,to_status,revision_id,actor_id,request_id) VALUES($1,$2,$3,'pack','pack','approved','delivered',$4,$5,$6)",[randomUUID(),this.organisationId,plan.id,share.revision_id,share.created_by,share.id]);
        }
      }
    });
  }
  async finish(job) {
    await this.pool.query("UPDATE twe.travel_pack_shares SET delivery_status='sent',lease_token=NULL,lease_until=NULL,last_error_code=NULL WHERE organisation_id=$1 AND id=$2 AND lease_token=$3",[this.organisationId,job.id,job.lease_token]);
  }
  async fail(job,blocked=false) {
    await this.pool.query("UPDATE twe.travel_pack_shares SET delivery_status=CASE WHEN $4 OR attempts>=5 OR expires_at<=now() OR first_attempt_at<now()-interval '23 hours' THEN 'failed' ELSE 'pending' END,available_at=now()+interval '1 minute'*power(2,attempts),lease_token=NULL,lease_until=NULL,last_error_code=CASE WHEN $4 THEN 'pack_delivery_blocked' ELSE 'delivery_failed' END WHERE organisation_id=$1 AND id=$2 AND lease_token=$3",[this.organisationId,job.id,job.lease_token,blocked]);
  }
  async expire() {
    await this.pool.query(`WITH candidate AS (SELECT id FROM twe.travel_pack_shares WHERE organisation_id=$1 AND environment=$2 AND delivery_status IN ('pending','processing') AND (lease_until IS NULL OR lease_until<=now()) AND (expires_at<=now() OR revoked_at IS NOT NULL OR attempts>=5 OR first_attempt_at<now()-interval '23 hours') ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED)
      UPDATE twe.travel_pack_shares s SET delivery_status='failed',lease_token=NULL,lease_until=NULL,last_error_code='delivery_window_closed' FROM candidate c WHERE s.id=c.id`,[this.organisationId,this.config.environment]);
  }
}
export function createPackOutbox(pool,organisationId,notificationConfig,linkConfig) {
  if (!linkConfig || linkConfig.environment!==notificationConfig.environment) throw new Error("Travel pack delivery environment mismatch.");
  return new TravelPackOutbox(pool,organisationId,notificationConfig,createPackCapabilities(linkConfig));
}
export async function deliverOnePack(outbox,sender,logger) {
  const job=await outbox.claim();
  if (!job) return false;
  try {
    await outbox.dispatch(job,sender,false);
    await outbox.dispatch(job,sender,true);
    await outbox.finish(job);
  } catch(error) {
    await outbox.fail(job,error?.message==="pack_delivery_blocked");
    logger?.warn({eventName:"travel_pack.delivery_failed",jobId:job.id},"Travel pack delivery requires review or retry");
  }
  return true;
}
