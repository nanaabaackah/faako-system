import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { hasPermission } from "../auth/permissions.js";
import { TravelPlanError,travelPlanBodySchema } from "./schema.js";
import { TravelPlanPayments,assertPackDelivery } from "./payments.js";
import { travelPackExpiresAt } from "./pack-access-policy.js";

const conflict=message=>new TravelPlanError(409,"conflict",message);
const recipient=z.object({name:z.string().trim().min(1).max(160),email:z.string().trim().email().max(254).transform(value=>value.toLowerCase())}).strict();
export const packDeliverySchema=z.object({expectedVersion:z.number().int().min(1).max(2147483646),recipient:recipient.optional()}).strict();
export function packRecipients(groupRows,manualRecipient,isGroup) {
  if (isGroup) {
    if (manualRecipient || groupRows.length<2 || groupRows.some(row=>row.decision!=="accepted")) throw conflict("Use the accepted group roster.");
    return groupRows.map(row=>recipient.parse(row.name===undefined?row:{name:row.name,email:row.email}));
  }
  if (!manualRecipient) throw conflict("Confirm the traveller's name and email.");
  return [recipient.parse(manualRecipient)];
}
export function validatePackDelivery(plan,summary,approvedBody,now=Date.now()) {
  assertPackDelivery(plan,summary);
  const body=travelPlanBodySchema.parse(approvedBody);
  const expiresAt=travelPackExpiresAt(body.trip.endDate);
  if (Date.parse(expiresAt)<=now) throw conflict("The travel pack access period has ended.");
  return {body,expiresAt};
}
export class TravelPackDelivery {
  constructor(pool,organisationId,environment,{enabled=false}={}) { Object.assign(this,{pool,organisationId,environment,enabled}); }
  async lockPlan(client,reference,write=false) {
    const {rows}=await client.query("SELECT id,stage,status,version,approved_revision_id,proposal_snapshot_revision_id FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL "+(write?"FOR UPDATE":"FOR SHARE"),[this.organisationId,reference]);
    if (!rows[0]) throw new TravelPlanError(404,"not_found","Travel plan not found.");
    if (rows[0].stage!=="pack") throw conflict("Delivery is only available for travel packs.");
    return rows[0];
  }
  async roster(client,plan) {
    if (!plan.proposal_snapshot_revision_id) return [];
    return (await client.query(`SELECT p.name,p.email,d.decision FROM twe.proposal_participants p
      LEFT JOIN twe.proposal_participant_decisions d ON d.organisation_id=p.organisation_id AND d.plan_id=p.plan_id AND d.revision_id=p.revision_id AND d.participant_id=p.id
      WHERE p.organisation_id=$1 AND p.plan_id=$2 AND p.revision_id=$3 ORDER BY p.created_at,p.id`,[this.organisationId,plan.id,plan.proposal_snapshot_revision_id])).rows;
  }
  async get(reference) {
    return transaction(this.pool,async client=>{
      const plan=await this.lockPlan(client,reference);
      const {summary}=await new TravelPlanPayments(this.pool,this.organisationId).state(client,plan.id);
      const shares=(await client.query(`SELECT s.id,s.recipient_name,s.recipient_email,s.expires_at,s.revoked_at,s.delivery_status,m.status AS email_status
        FROM twe.travel_pack_shares s JOIN twe.communication_messages m ON m.organisation_id=s.organisation_id AND m.id=s.client_message_id
        WHERE s.organisation_id=$1 AND s.plan_id=$2 AND s.environment=$3 AND s.revision_id=$4 ORDER BY s.created_at DESC LIMIT 100`,[this.organisationId,plan.id,this.environment,plan.approved_revision_id])).rows;
      return {deliveryEnabled:this.enabled,fullyPaid:summary.fullyPaid,group:Boolean(plan.proposal_snapshot_revision_id),recipients:await this.roster(client,plan),shares};
    });
  }
  async queue(reference,input,actor,requestId) {
    if (!hasPermission(actor,"plans.deliver",this.organisationId)) throw new TravelPlanError(403,"permission_error","Delivery requires Owner or Superadmin.");
    if (!this.enabled) throw new TravelPlanError(503,"service_unavailable","Travel pack delivery is not enabled.");
    const value=packDeliverySchema.parse(input);
    return transaction(this.pool,async client=>{
      const plan=await this.lockPlan(client,reference,true);
      if (plan.version!==value.expectedVersion) throw conflict("Refresh the travel pack.");
      const {summary}=await new TravelPlanPayments(this.pool,this.organisationId).state(client,plan.id);
      assertPackDelivery(plan,summary);
      const revision=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,plan.approved_revision_id])).rows[0];
      if (!revision) throw conflict("Approved travel pack not found.");
      const {body,expiresAt}=validatePackDelivery(plan,summary,revision.body);
      // Private documents require separate recipient authorisation and delivery
      // support. Fail closed rather than silently deliver incomplete packs.
      if (body.sections.some(section=>section.visible&&section.type==="documents"&&section.content.items.length)) throw conflict("Protected document delivery is not available yet.");
      const recipients=packRecipients(await this.roster(client,plan),value.recipient,Boolean(plan.proposal_snapshot_revision_id));
      const prior=(await client.query("SELECT recipient_email,revision_id,revoked_at FROM twe.travel_pack_shares WHERE organisation_id=$1 AND plan_id=$2 AND environment=$3 AND revoked_at IS NULL FOR UPDATE",[this.organisationId,plan.id,this.environment])).rows;
      if (prior.length) {
        if (prior.length===recipients.length && prior.every(row=>row.revision_id===plan.approved_revision_id&&recipients.some(item=>item.email===row.recipient_email))) return {queued:0,total:recipients.length,expiresAt};
        throw conflict("Review the existing travel pack links first.");
      }
      for (const item of recipients) {
        const customer=randomUUID(),staff=randomUUID(),share=randomUUID();
        const generation=(await client.query("SELECT COALESCE(max(generation),0)::int+1 AS next FROM twe.travel_pack_shares WHERE organisation_id=$1 AND plan_id=$2 AND recipient_email=$3",[this.organisationId,plan.id,item.email])).rows[0].next;
        const prefix=this.environment==="production"?"":"[STAGING] ";
        for (const [messageId,address,name,key,subject] of [
          [customer,item.email,item.name,"travel-pack-client","Your travel pack"],
          [staff,"notifications@travelwitheasegh.com",null,"travel-pack-staff","Travel pack delivery notice"],
        ]) await client.query("INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,recipient_name,template_key,subject) VALUES($1,$2,$3,'travel_plan',$4,$5,$6,$7,$8)",[messageId,this.organisationId,this.environment,plan.id,this.environment==="production"?address:"testing@travelwitheasegh.com",this.environment==="production"?name:null,key,prefix+"Travel With Ease — "+subject]);
        await client.query("INSERT INTO twe.travel_pack_shares(id,organisation_id,plan_id,revision_id,environment,recipient_email,recipient_name,generation,trip_end_date,expires_at,created_by,client_message_id,staff_message_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",[share,this.organisationId,plan.id,plan.approved_revision_id,this.environment,item.email,item.name,generation,body.trip.endDate,expiresAt,actor.id,customer,staff]);
      }
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.pack_delivery_queued",recordId:plan.id,requestId});
      return {queued:recipients.length,total:recipients.length,expiresAt};
    });
  }
}
