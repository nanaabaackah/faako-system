import { randomUUID } from "node:crypto";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { hasPermission } from "../auth/permissions.js";
import { ProposalParticipants } from "./participants.js";
import { TravelPlanError } from "./schema.js";
import { readProposalLinkConfig, createProposalCapabilities } from "./proposal-capabilities.js";
import { proposalDeliveryTemplate } from "../notifications/enquiry-template.js";
import { readProposalClientSettings } from "./proposal-client.js";

const testMailbox = "testing@travelwitheasegh.com";
const staffMailbox = "notifications@travelwitheasegh.com";
const conflict = message => new TravelPlanError(409,"conflict",message);
export function proposalDeliveryConfig(env=process.env) {
  // Do not enable until public client routes and verification are deployed.
  if (env.TWE_PROPOSAL_DELIVERY_ENABLED !== "true") return null;
  const config=readProposalLinkConfig(env);
  if (!config) throw new Error("Proposal delivery requires sharing configuration.");
  const terms=readProposalClientSettings(env);
  if (!terms) throw new Error("Proposal delivery requires the enabled client and approved terms.");
  return {...config,terms};
}
export function proposalDeliveryAvailable(env=process.env) {
  try { return Boolean(proposalDeliveryConfig(env)); } catch { return false; }
}
const recipientFor=(environment,email)=>environment==="production"?email:testMailbox;
export function proposalPayload(config,share,capabilities,staff=false) {
  if (config.environment!==share.environment) throw new Error("delivery_configuration_changed");
  const origin=config.environment==="production"?"https://travelwitheasegh.com":"https://staging.travelwitheasegh.com";
  const url=staff?new URL("/",config.portalOrigin):new URL("/proposal",origin);
  if (staff) url.searchParams.set("section","plans");
  else url.hash="access="+capabilities.issueLink(share);
  return {from:config.from,to:[recipientFor(config.environment,staff?staffMailbox:share.recipient_email)],
    ...proposalDeliveryTemplate({staff,url:url.href,staging:config.environment!=="production"})};
}
export class ProposalDelivery {
  constructor(pool,organisationId,config) { Object.assign(this,{pool,organisationId,config}); }
  async queue(reference,expectedVersion,actor,requestId) {
    if (!hasPermission(actor,"plans.deliver",this.organisationId)) throw new TravelPlanError(403,"permission_error","Delivery requires Owner or Superadmin.");
    if (!this.config) throw new TravelPlanError(503,"service_unavailable","Proposal delivery is not enabled.");
    return transaction(this.pool,async client=>{
      const participants=new ProposalParticipants(this.pool,this.organisationId);
      const plan=await participants.lockPlan(client,reference,true);
      if (plan.version!==expectedVersion || !plan.approved_revision_id || !["approved","sent","viewed"].includes(plan.status)) throw conflict("Approve the current proposal before sending.");
      const roster=await participants.state(client,plan);
      if (roster.total<2) throw conflict("Lock the complete group roster before sending.");
      if (!this.config.terms) throw conflict("Approved proposal terms are not configured.");
      await client.query("INSERT INTO twe.proposal_terms_snapshots(organisation_id,plan_id,revision_id,terms_version,terms_text) VALUES($1,$2,$3,$4,$5) ON CONFLICT(organisation_id,plan_id,revision_id) DO NOTHING",[this.organisationId,plan.id,plan.approved_revision_id,this.config.terms.version,this.config.terms.text]);
      const existing=(await client.query("SELECT participant_id FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3",[this.organisationId,plan.id,plan.approved_revision_id])).rows;
      const seen=new Set(existing.map(row=>row.participant_id));
      let queued=0;
      for (const item of roster.items) {
        if (seen.has(item.id) || item.decision!=="pending") continue;
        const id=randomUUID(), customer=randomUUID(), staff=randomUUID();
        const generation=(await client.query("SELECT COALESCE(max(generation),0)::int+1 AS next FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 AND recipient_email=$3",[this.organisationId,plan.id,item.email])).rows[0].next;
        const prefix=this.config.environment==="production"?"":"[STAGING] ";
        for (const [messageId,email,name,key,subject] of [
          [customer,recipientFor(this.config.environment,item.email),this.config.environment==="production"?item.name:null,"proposal-client",prefix+"Travel With Ease — Your group proposal"],
          [staff,recipientFor(this.config.environment,staffMailbox),null,"proposal-staff",prefix+"Travel With Ease — Proposal delivery notice"],
        ]) await client.query("INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,recipient_name,template_key,subject) VALUES($1,$2,$3,'travel_plan',$4,$5,$6,$7,$8)",[messageId,this.organisationId,this.config.environment,plan.id,email,name,key,subject]);
        await client.query("INSERT INTO twe.proposal_shares(id,organisation_id,plan_id,revision_id,environment,generation,recipient_email,recipient_name,created_by,expires_at,client_message_id,staff_message_id,participant_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+interval '7 days',$10,$11,$12)",[id,this.organisationId,plan.id,plan.approved_revision_id,this.config.environment,generation,item.email,item.name,actor.id,customer,staff,item.id]);
        queued++;
      }
      if (queued) await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.proposal_delivery_queued",recordId:plan.id,requestId});
      return {queued,total:roster.total};
    });
  }
}
export class ProposalDeliveryOutbox {
  constructor(pool,organisationId,config,capabilities) { Object.assign(this,{pool,organisationId,config,capabilities}); }
  async claim() {
    return transaction(this.pool,async client=>{
      const result=await client.query(`WITH candidate AS (
        SELECT s.id FROM twe.proposal_shares s JOIN twe.travel_plans p ON p.organisation_id=s.organisation_id AND p.id=s.plan_id
        WHERE s.organisation_id=$1 AND s.environment=$2 AND s.revoked_at IS NULL AND s.expires_at>now()
          AND s.attempts<5 AND (s.first_attempt_at IS NULL OR s.first_attempt_at>now()-interval '23 hours')
          AND p.stage='proposal' AND p.approved_revision_id=s.revision_id AND p.archived_at IS NULL AND p.status IN ('approved','sent','viewed','accepted','declined')
          AND ((s.delivery_status='pending' AND s.available_at<=now()) OR (s.delivery_status='processing' AND s.lease_until<=now()))
        ORDER BY s.created_at,s.id FOR UPDATE OF s SKIP LOCKED LIMIT 1)
        UPDATE twe.proposal_shares s SET delivery_status='processing',attempts=attempts+1,lease_token=$3,lease_until=now()+interval '1 minute',first_attempt_at=COALESCE(first_attempt_at,now())
        FROM candidate c WHERE s.id=c.id RETURNING s.*`,[this.organisationId,this.config.environment,randomUUID()]);
      return result.rows[0];
    });
  }
  async current(job) {
    const {rows}=await this.pool.query(`SELECT s.*,c.provider_id AS client_provider_id,m.provider_id AS staff_provider_id
      FROM twe.proposal_shares s JOIN twe.travel_plans p ON p.organisation_id=s.organisation_id AND p.id=s.plan_id
      JOIN twe.communication_messages c ON c.organisation_id=s.organisation_id AND c.id=s.client_message_id
      JOIN twe.communication_messages m ON m.organisation_id=s.organisation_id AND m.id=s.staff_message_id
      WHERE s.organisation_id=$1 AND s.environment=$2 AND s.id=$3 AND s.lease_token=$4 AND s.delivery_status='processing'
      AND s.lease_until>now() AND s.revoked_at IS NULL AND s.expires_at>now() AND p.stage='proposal'
      AND p.approved_revision_id=s.revision_id AND p.archived_at IS NULL AND p.status IN ('approved','sent','viewed','accepted','declined')`,[this.organisationId,this.config.environment,job.id,job.lease_token]);
    return rows[0];
  }
  async recordProvider(job,staff,providerId) {
    return transaction(this.pool,async client=>{
      // Plan-first lock matches roster/revision transitions.
      const plan=(await client.query("SELECT id,stage,status,approved_revision_id FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2 FOR UPDATE",[this.organisationId,job.plan_id])).rows[0];
      const share=(await client.query("SELECT id FROM twe.proposal_shares WHERE organisation_id=$1 AND id=$2 AND lease_token=$3 AND delivery_status='processing' FOR UPDATE",[this.organisationId,job.id,job.lease_token])).rows[0];
      if (!share) throw new Error("delivery_lease_lost");
      const messageId=staff?job.staff_message_id:job.client_message_id;
      const result=await client.query("UPDATE twe.communication_messages SET provider_id=$3,status=CASE WHEN status='queued' THEN 'sent' ELSE status END,updated_at=now(),status_updated_at=CASE WHEN status='queued' THEN now() ELSE status_updated_at END WHERE organisation_id=$1 AND id=$2 AND (provider_id IS NULL OR provider_id=$3)",[this.organisationId,messageId,providerId]);
      if (result.rowCount!==1) throw new Error("provider_reconciliation_required");
      if (!staff && plan?.stage==="proposal" && plan.status==="approved" && plan.approved_revision_id===job.revision_id) {
        await client.query("UPDATE twe.travel_plans SET status='sent',updated_at=now() WHERE organisation_id=$1 AND id=$2",[this.organisationId,job.plan_id]);
        await client.query("INSERT INTO twe.travel_plan_transitions(id,organisation_id,plan_id,from_stage,to_stage,from_status,to_status,revision_id,actor_id,request_id) VALUES($1,$2,$3,'proposal','proposal','approved','sent',$4,$5,$6)",[randomUUID(),this.organisationId,job.plan_id,job.revision_id,job.created_by,job.id]);
      }
    });
  }
  async finish(job) {
    await this.pool.query("UPDATE twe.proposal_shares SET delivery_status='sent',lease_token=NULL,lease_until=NULL,last_error_code=NULL WHERE organisation_id=$1 AND id=$2 AND lease_token=$3",[this.organisationId,job.id,job.lease_token]);
  }
  async fail(job) {
    await this.pool.query("UPDATE twe.proposal_shares SET delivery_status=CASE WHEN attempts>=5 OR expires_at<=now() OR first_attempt_at<now()-interval '23 hours' THEN 'failed' ELSE 'pending' END,available_at=now()+interval '1 minute'*power(2,attempts),lease_token=NULL,lease_until=NULL,last_error_code='delivery_failed' WHERE organisation_id=$1 AND id=$2 AND lease_token=$3",[this.organisationId,job.id,job.lease_token]);
  }
  async expire() {
    // Bounded reconciliation of expired leases and retry windows, no payload deletion.
    await this.pool.query(`WITH candidate AS (SELECT id FROM twe.proposal_shares WHERE organisation_id=$1 AND environment=$2 AND delivery_status IN ('pending','processing') AND (lease_until IS NULL OR lease_until<=now()) AND (expires_at<=now() OR revoked_at IS NOT NULL OR attempts>=5 OR first_attempt_at<now()-interval '23 hours') ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED)
      UPDATE twe.proposal_shares s SET delivery_status='failed',lease_token=NULL,lease_until=NULL,last_error_code='delivery_window_closed' FROM candidate c WHERE s.id=c.id`,[this.organisationId,this.config.environment]);
  }
}
export async function deliverOneProposal(outbox,sender,logger) {
  const job=await outbox.claim();
  if (!job) return false;
  try {
    let share=await outbox.current(job);
    if (!share) throw new Error("delivery_unavailable");
    if (!share.client_provider_id) {
      const providerId=await sender.sendMessage(proposalPayload(outbox.config,share,outbox.capabilities),"twe-"+job.environment+"-proposal-client-"+job.id);
      await outbox.recordProvider(job,false,providerId);
    }
    share=await outbox.current(job);
    if (!share) throw new Error("delivery_unavailable");
    if (!share.staff_provider_id) {
      const providerId=await sender.sendMessage(proposalPayload(outbox.config,share,outbox.capabilities,true),"twe-"+job.environment+"-proposal-staff-"+job.id);
      await outbox.recordProvider(job,true,providerId);
    }
    await outbox.finish(job);
  } catch {
    await outbox.fail(job);
    logger?.warn({eventName:"proposal.delivery_failed",jobId:job.id},"Proposal delivery follows bounded retry policy");
  }
  return true;
}
export function createProposalOutbox(pool,organisationId,notificationConfig,linkConfig) {
  if (!linkConfig || linkConfig.environment!==notificationConfig.environment) throw new Error("Proposal delivery environment mismatch.");
  return new ProposalDeliveryOutbox(pool,organisationId,notificationConfig,createProposalCapabilities(linkConfig));
}
