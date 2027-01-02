import { travelPackSubject } from "../notifications/enquiry-template.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { hasPermission } from "../auth/permissions.js";
import { TravelPlanError,travelPlanBodySchema } from "./schema.js";
import { TravelPlanPayments,assertPackDelivery } from "./payments.js";
import { travelPackExpiresAt } from "./pack-access-policy.js";
import { visiblePackDocuments,readTravelDocumentConfig } from "./pack-documents.js";
import { activeTransactionalCopy } from "../notifications/transactional-templates.js";
import { assertTripOpen } from "./lifecycle.js";

const conflict=message=>new TravelPlanError(409,"conflict",message);
const recipient=z.object({name:z.string().trim().min(1).max(160),email:z.string().trim().email().max(254).transform(value=>value.toLowerCase())}).strict();
const assignment=z.object({documentId:z.string().uuid(),recipientEmails:z.array(z.string().trim().email().max(254).transform(v=>v.toLowerCase())).min(1).max(100)}).strict();
export const packDeliverySchema=z.object({expectedVersion:z.number().int().min(1).max(2147483646),recipient:recipient.optional(),documentAssignments:z.array(assignment).max(100).default([])}).strict();
export function validateDocumentAssignments(documents,recipients,assignments){
  const expected=new Set(documents.map(d=>d.documentId)),emails=new Set(recipients.map(r=>r.email)),seen=new Set();
  if(expected.size>100||assignments.length!==expected.size)throw conflict("Assign every booking attachment to its intended traveller(s).");
  for(const assignment of assignments){
    if(!expected.has(assignment.documentId)||seen.has(assignment.documentId)||!assignment.recipientEmails.length||new Set(assignment.recipientEmails).size!==assignment.recipientEmails.length||assignment.recipientEmails.some(email=>!emails.has(email)))throw conflict("Check booking attachment recipients.");
    seen.add(assignment.documentId);
  }
  return assignments;
}
export const packLinkActionSchema=z.object({expectedVersion:z.number().int().min(1),shareId:z.string().uuid(),messageId:z.string().uuid(),action:z.enum(["resend","regenerate","revoke"])}).strict();
export function assertPackLinkAction(share,action,now=Date.now()) {
  if(share.delivery_status==="processing")throw conflict("Delivery is processing. Try again shortly.");
  if(action==="revoke"){if(share.revoked_at)throw conflict("Link already revoked.");return;}
  if(share.delivery_status==="pending")throw conflict("Delivery is queued.");
  if(new Date(share.expires_at).getTime()<=now)throw conflict("The access period has ended.");
  if(action==="resend"&&share.revoked_at)throw conflict("Regenerate the revoked link.");
}
export function packRecipients(groupRows,manualRecipient,isGroup) {
  if (isGroup) {
    if (manualRecipient || groupRows.length<2 || groupRows.some(row=>row.decision!=="accepted")) throw conflict("Use the accepted group roster.");
    return groupRows.map(row=>recipient.parse(row.name===undefined?row:{name:row.name,email:row.email}));
  }
  if (!manualRecipient) throw conflict("Confirm the traveller's name and email.");
  return [recipient.parse(manualRecipient)];
}
export function validatePackDelivery(plan,summary,approvedBody,now=Date.now(),statuses=["approved"]) {
  assertPackDelivery(plan,summary,statuses);
  const body=travelPlanBodySchema.parse(approvedBody);
  if(visiblePackDocuments(body).length)throw conflict("Remove booking attachments before sending a test Travel Pack. Secure attachments are not enabled.");
  const expiresAt=travelPackExpiresAt(body.trip.endDate);
  if (Date.parse(expiresAt)<=now) throw conflict("The travel pack access period has ended.");
  return {body,expiresAt};
}
export class TravelPackDelivery {
  constructor(pool,organisationId,environment,{enabled=false}={}) { Object.assign(this,{pool,organisationId,environment,enabled}); }
  async lockPlan(client,reference,write=false) {
    const {rows}=await client.query("SELECT id,stage,status,version,approved_revision_id,destination,proposal_snapshot_revision_id,applied_proposal_id,applied_proposal_revision_id FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL "+(write?"FOR UPDATE":"FOR SHARE"),[this.organisationId,reference]);
    if (!rows[0]) throw new TravelPlanError(404,"not_found","Travel plan not found.");
    if (rows[0].stage!=="pack") throw conflict("Delivery is only available for travel packs.");
    return rows[0];
  }
  async roster(client,plan) {
    if (!plan.proposal_snapshot_revision_id) return [];
    if(plan.applied_proposal_id){
      // Revisions are append-only and the caller already holds the pack row
      // lock. A row-lock clause here would require UPDATE privilege that the
      // restricted runtime role deliberately lacks for revision history.
      const applied=(await client.query(`SELECT r.id FROM twe.travel_plan_revisions r
        JOIN twe.travel_plans p ON p.organisation_id=r.organisation_id AND p.id=r.plan_id
        WHERE r.organisation_id=$1 AND r.plan_id=$2 AND r.id=$3 AND r.stage='proposal' AND p.archived_at IS NULL`,[this.organisationId,plan.applied_proposal_id,plan.applied_proposal_revision_id])).rows[0];
      if(!applied)throw conflict("The accepted proposal revision linked to this Travel Pack is unavailable.");
      return (await client.query(`SELECT p.name,p.email,d.decision FROM twe.proposal_participants p
        LEFT JOIN twe.proposal_participant_decisions d ON d.organisation_id=p.organisation_id AND d.plan_id=p.plan_id AND d.revision_id=p.revision_id AND d.participant_id=p.id
        WHERE p.organisation_id=$1 AND p.plan_id=$2 AND p.revision_id=$3 ORDER BY p.created_at,lower(p.name),p.id`,[this.organisationId,plan.applied_proposal_id,plan.applied_proposal_revision_id])).rows;
    }
    return (await client.query(`SELECT p.name,p.email,d.decision FROM twe.proposal_participants p
      LEFT JOIN twe.proposal_participant_decisions d ON d.organisation_id=p.organisation_id AND d.plan_id=p.plan_id AND d.revision_id=p.revision_id AND d.participant_id=p.id
      WHERE p.organisation_id=$1 AND p.plan_id=$2 AND p.revision_id=$3 ORDER BY p.created_at,lower(p.name),p.id`,[this.organisationId,plan.id,plan.proposal_snapshot_revision_id])).rows;
  }
  async get(reference) {
    return transaction(this.pool,async client=>{
      const plan=await this.lockPlan(client,reference);
      const {summary}=await new TravelPlanPayments(this.pool,this.organisationId).state(client,plan.id);
      const shares=(await client.query(`SELECT s.id,s.client_message_id AS message_id,s.recipient_name,s.recipient_email,s.expires_at,s.revoked_at,s.delivery_status,m.status AS email_status
        FROM twe.travel_pack_shares s JOIN twe.communication_messages m ON m.organisation_id=s.organisation_id AND m.id=s.client_message_id
        WHERE s.organisation_id=$1 AND s.plan_id=$2 AND s.environment=$3 AND s.revision_id=$4 AND NOT EXISTS (SELECT 1 FROM twe.travel_pack_shares newer WHERE newer.organisation_id=s.organisation_id AND newer.plan_id=s.plan_id AND newer.environment=s.environment AND newer.recipient_email=s.recipient_email AND newer.generation>s.generation) ORDER BY s.created_at DESC LIMIT 100`,[this.organisationId,plan.id,this.environment,plan.approved_revision_id])).rows;
      let documents=[];
      if(plan.approved_revision_id){
        const revision=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,plan.approved_revision_id])).rows[0];
        if(revision)documents=visiblePackDocuments(revision.body).map(({documentId,label})=>({documentId,label}));
      }
      return {deliveryEnabled:this.enabled,fullyPaid:summary.fullyPaid,status:plan.status,version:plan.version,group:Boolean(plan.proposal_snapshot_revision_id),recipients:await this.roster(client,plan),shares,documents:[...new Map(documents.map(item=>[item.documentId,item])).values()]};
    });
  }
  async createMessages(client,plan,item,prior=null,updated=false) {
        const customer=randomUUID(),staff=randomUUID();
        const staging=this.environment!=="production";
        for (const [messageId,address,name,key,subject] of [
          [customer,item.email,item.name,"travel-pack-client",travelPackSubject({name:item.name,destination:plan.destination,updated,staging,copy:await activeTransactionalCopy(client,this.organisationId,"travel-pack-client")})],
          [staff,"notifications@travelwitheasegh.com",null,"travel-pack-staff",(staging?"[STAGING] ":"")+"Travel With Ease — Travel pack delivery notice"],
        ]) await client.query("INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,recipient_name,template_key,subject,resend_of_message_id) VALUES($1,$2,$3,'travel_plan',$4,$5,$6,$7,$8,$9)",[messageId,this.organisationId,this.environment,plan.id,this.environment==="production"?address:"testing@travelwitheasegh.com",this.environment==="production"?name:null,key,subject,key==="travel-pack-client"?prior?.client_message_id||null:prior?.staff_message_id||null]);

    return {customer,staff};
  }
  async createShare(client,plan,item,tripEndDate,expiresAt,actor,prior=null) {
        const share=randomUUID();
        const {customer,staff}=await this.createMessages(client,plan,item,prior);
        const generation=(await client.query("SELECT COALESCE(max(generation),0)::int+1 AS next FROM twe.travel_pack_shares WHERE organisation_id=$1 AND plan_id=$2 AND recipient_email=$3",[this.organisationId,plan.id,item.email])).rows[0].next;
        await client.query("INSERT INTO twe.travel_pack_shares(id,organisation_id,plan_id,revision_id,environment,recipient_email,recipient_name,generation,trip_end_date,expires_at,created_by,client_message_id,staff_message_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",[share,this.organisationId,plan.id,plan.approved_revision_id,this.environment,item.email,item.name,generation,tripEndDate,expiresAt,actor.id,customer,staff]);
  }
  // Amendments update the existing share in place so the traveller's saved
  // link keeps working. first_sent_at is kept: the link was already delivered.
  async refreshShare(client,plan,item,tripEndDate,expiresAt,prior) {
    const {customer,staff}=await this.createMessages(client,plan,item,prior,true);
    await client.query(`UPDATE twe.travel_pack_shares SET revision_id=$3,recipient_name=$4,trip_end_date=$5,expires_at=$6,client_message_id=$7,staff_message_id=$8,
      delivery_status='pending',attempts=0,available_at=now(),first_attempt_at=NULL,lease_token=NULL,lease_until=NULL,last_error_code=NULL
      WHERE organisation_id=$1 AND id=$2 AND revoked_at IS NULL`,[this.organisationId,prior.id,plan.approved_revision_id,item.name,tripEndDate,expiresAt,customer,staff]);
  }
  async manage(reference,input,actor,requestId) {
    if(!hasPermission(actor,"plans.deliver",this.organisationId))throw new TravelPlanError(403,"permission_error","Delivery requires Owner or Superadmin.");
    const value=packLinkActionSchema.parse(input);
    if(value.action!=="revoke"&&!this.enabled)throw new TravelPlanError(503,"service_unavailable","Travel pack delivery is not enabled.");
    return transaction(this.pool,async client=>{
      const plan=await this.lockPlan(client,reference,true);
      if(plan.version!==value.expectedVersion||!["approved","delivered"].includes(plan.status))throw conflict("Refresh the travel pack.");
      const share=(await client.query("SELECT s.*,s.trip_end_date::text AS trip_end_date FROM twe.travel_pack_shares s WHERE s.organisation_id=$1 AND s.plan_id=$2 AND s.revision_id=$3 AND s.environment=$4 AND s.id=$5 FOR UPDATE",[this.organisationId,plan.id,plan.approved_revision_id,this.environment,value.shareId])).rows[0];
      if(!share||share.client_message_id!==value.messageId)throw conflict("Link changed. Refresh before continuing.");
      const latest=(await client.query("SELECT id FROM twe.travel_pack_shares WHERE organisation_id=$1 AND plan_id=$2 AND environment=$3 AND recipient_email=$4 ORDER BY generation DESC LIMIT 1",[this.organisationId,plan.id,this.environment,share.recipient_email])).rows[0];
      if(latest?.id!==share.id)throw conflict("Use the latest link.");
      assertPackLinkAction(share,value.action);
      let revision=null;
      if(value.action!=="revoke"){
        const {summary}=await new TravelPlanPayments(this.pool,this.organisationId).state(client,plan.id);
        if(!summary.fullyPaid)throw conflict("Confirm the outstanding balance.");
        revision=(await client.query("SELECT body,created_at FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
        if(!revision)throw conflict("Approved travel pack not found.");
        validatePackDelivery(plan,summary,revision.body,Date.now(),["approved","delivered"]);
      }
      await client.query("UPDATE twe.communication_messages SET status='suppressed',last_error_code='link_replaced',status_updated_at=now(),updated_at=now() WHERE organisation_id=$1 AND id IN ($2,$3) AND status='queued' AND provider_id IS NULL",[this.organisationId,share.client_message_id,share.staff_message_id]);
      if(value.action!=="resend"){
        await client.query("UPDATE twe.travel_pack_shares SET revoked_at=COALESCE(revoked_at,now()),delivery_status=CASE WHEN delivery_status='sent' THEN 'sent' ELSE 'cancelled' END,lease_token=NULL,lease_until=NULL WHERE organisation_id=$1 AND id=$2",[this.organisationId,share.id]);
      }
      const item={name:share.recipient_name,email:share.recipient_email};
      if(value.action==="regenerate")await this.createShare(client,plan,item,share.trip_end_date,share.expires_at,actor,share);
      if(value.action==="resend"){
        const {customer,staff}=await this.createMessages(client,plan,item,share,new Date(revision.created_at)>new Date(share.created_at));
        await client.query("UPDATE twe.travel_pack_shares SET client_message_id=$3,staff_message_id=$4,delivery_status='pending',attempts=0,available_at=now(),first_attempt_at=NULL,lease_token=NULL,lease_until=NULL,last_error_code=NULL WHERE organisation_id=$1 AND id=$2",[this.organisationId,share.id,customer,staff]);
      }
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.pack_link_"+value.action,recordId:share.id,requestId});
      return {action:value.action};
    });
  }
  async queue(reference,input,actor,requestId) {
    if (!hasPermission(actor,"plans.deliver",this.organisationId)) throw new TravelPlanError(403,"permission_error","Delivery requires Owner or Superadmin.");
    if (!this.enabled) throw new TravelPlanError(503,"service_unavailable","Travel pack delivery is not enabled.");
    const value=packDeliverySchema.parse(input);
    return transaction(this.pool,async client=>{
      const plan=await this.lockPlan(client,reference,true);
      await assertTripOpen(client,this.organisationId,plan.id);
      if (plan.version!==value.expectedVersion) throw conflict("Refresh the travel pack.");
      const {summary}=await new TravelPlanPayments(this.pool,this.organisationId).state(client,plan.id);
      assertPackDelivery(plan,summary);
      const revision=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,plan.approved_revision_id])).rows[0];
      if (!revision) throw conflict("Approved travel pack not found.");
      const {body,expiresAt}=validatePackDelivery(plan,summary,revision.body);
      const recipients=packRecipients(await this.roster(client,plan),value.recipient,Boolean(plan.proposal_snapshot_revision_id));
      const prior=(await client.query("SELECT recipient_email,revision_id,revoked_at FROM twe.travel_pack_shares WHERE organisation_id=$1 AND plan_id=$2 AND environment=$3 AND revoked_at IS NULL FOR UPDATE",[this.organisationId,plan.id,this.environment])).rows;
      if (prior.length) {
        if (prior.length===recipients.length && prior.every(row=>row.revision_id===plan.approved_revision_id&&recipients.some(item=>item.email===row.recipient_email))) return {queued:0,total:recipients.length,expiresAt};
        throw conflict("Review the existing travel pack links first.");
      }
      const documents=visiblePackDocuments(body);
      const assignments=validateDocumentAssignments(documents,recipients,value.documentAssignments);
      if(documents.length){
        if(documents.some(item=>item.classification!=="standard"))throw conflict("Only permitted booking attachments can be sent.");
        let storage=null;try{storage=readTravelDocumentConfig();}catch{/* fail closed */}
        if(!storage)throw conflict("Private booking attachment storage is unavailable.");
        const ids=[...new Set(documents.map(item=>item.documentId))];
        const available=await client.query("SELECT id FROM twe.travel_documents WHERE organisation_id=$1 AND plan_id=$2 AND id=ANY($3::uuid[]) AND classification='standard' AND status='available' AND booking_kind IS NOT NULL FOR SHARE",[this.organisationId,plan.id,ids]);
        if(available.rowCount!==ids.length)throw conflict("A booking attachment is unavailable or belongs to another pack.");
        // Grants and queued messages commit together. No default access for group members.
        for(const assignment of assignments)for(const email of assignment.recipientEmails){
          await client.query("INSERT INTO twe.travel_pack_document_grants(organisation_id,plan_id,revision_id,document_id,recipient_email,granted_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",[this.organisationId,plan.id,plan.approved_revision_id,assignment.documentId,email,actor.id]);
        }
      }
      for (const item of recipients) {
        await this.createShare(client,plan,item,body.trip.endDate,expiresAt,actor);
      }
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.pack_delivery_queued",recordId:plan.id,requestId});
      return {queued:recipients.length,total:recipients.length,expiresAt};
    });
  }
}
