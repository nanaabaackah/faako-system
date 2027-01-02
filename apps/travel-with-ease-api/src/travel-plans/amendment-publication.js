import { randomUUID } from "node:crypto";
import { assertProposalAllowed } from "./trip-type.js";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { hasPermission } from "../auth/permissions.js";
import { amendmentTransition,proposalAmendmentImpact } from "./amendments.js";
import { travelPackExpiresAt } from "./pack-access-policy.js";
import { TravelPlanError,travelPlanBodySchema } from "./schema.js";
import { assertTripOpen } from "./lifecycle.js";
import { publishedProposalTerms } from "./proposal-terms.js";

const conflict=message=>new TravelPlanError(409,"conflict",message);

export class TravelPlanAmendmentPublication {
  constructor(repository,{proposalDelivery=null,packDelivery=null}={}) {
    Object.assign(this,{repository,proposalDelivery,packDelivery,pool:repository.pool,organisationId:repository.organisationId});
  }

  async publish(reference,expectedVersion,actor,requestId) {
    this.repository.assertActor(actor);
    const transition=amendmentTransition("approved","publish",{canApprove:hasPermission(actor,"plans.approve",this.organisationId)});
    if(!transition.allowed)throw new TravelPlanError(transition.status,"permission_error",transition.message);
    return transaction(this.pool,async client=>{
      const plan=(await client.query(`SELECT id,reference,stage,status,version,draft_revision_id,approved_revision_id,
        amendment_status,amendment_base_revision_id,title,destination,start_date,end_date,currency
        FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL FOR UPDATE`,[this.organisationId,reference])).rows[0];
      this.repository.assertTransition(plan,expectedVersion,plan?.status);
      await assertTripOpen(client,this.organisationId,plan.id);
      if(plan.amendment_status!=="approved"||!plan.draft_revision_id||!plan.approved_revision_id||plan.amendment_base_revision_id!==plan.approved_revision_id)throw conflict("Approve the current update before publishing it.");
      // Revisions are append-only and the parent plan row is already locked.
      // A row-lock clause would additionally require UPDATE privilege, which the
      // deliberately restricted runtime role must never receive for history.
      const revisions=await client.query("SELECT id,body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=ANY($3::uuid[])",[this.organisationId,plan.id,[plan.approved_revision_id,plan.draft_revision_id]]);
      const bodies=new Map(revisions.rows.map(item=>[item.id,travelPlanBodySchema.parse(item.body)]));
      const before=bodies.get(plan.approved_revision_id),next=bodies.get(plan.draft_revision_id);
      if(!before||!next)throw conflict("The approved update is unavailable.");
      await this.repository.validateReferences(client,next,plan.id,plan.stage);
      if(plan.stage==="proposal")await assertProposalAllowed(client,this.organisationId,plan.id);
      const result=plan.stage==="proposal"
        ?await this.publishProposal(client,plan,before,next,actor)
        :await this.publishPack(client,plan,next,actor);
      await this.repository.recordTransition(client,{...plan,status:"amendment_approved"},{stage:plan.stage,status:"amendment_published",revisionId:plan.draft_revision_id},actor,requestId);
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.amendment_published",recordId:plan.id,requestId});
      return {reference,stage:plan.stage,status:result.status,amendment_status:null,version:plan.version,body:next,
        draft_revision_id:plan.draft_revision_id,approved_revision_id:plan.draft_revision_id,client_updated_at:result.clientUpdatedAt,
        acceptanceRequired:result.acceptanceRequired,notificationsQueued:result.notificationsQueued};
    });
  }

  // Lock the active shares of the outgoing revision and suppress any delivery
  // still queued for it. Shares are refreshed in place by the caller so the
  // client links stay stable; only shares that cannot be carried are revoked.
  async lockShares(client,table,planId,revisionId) {
    const rows=(await client.query(`SELECT id,environment,recipient_email,recipient_name,client_message_id,staff_message_id FROM twe.${table}
      WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3 AND revoked_at IS NULL ORDER BY recipient_email FOR UPDATE`,[this.organisationId,planId,revisionId])).rows;
    if(rows.length) {
      const ids=rows.flatMap(item=>[item.client_message_id,item.staff_message_id]);
      await client.query("UPDATE twe.communication_messages SET status='suppressed',last_error_code='revision_replaced',status_updated_at=now(),updated_at=now() WHERE organisation_id=$1 AND id=ANY($2::uuid[]) AND status='queued' AND provider_id IS NULL",[this.organisationId,ids]);
    }
    return rows;
  }

  async revokeShares(client,table,ids) {
    if(ids.length)await client.query(`UPDATE twe.${table} SET revoked_at=COALESCE(revoked_at,now()),delivery_status=CASE WHEN delivery_status='sent' THEN 'sent' ELSE 'cancelled' END,lease_token=NULL,lease_until=NULL
      WHERE organisation_id=$1 AND id=ANY($2::uuid[]) AND revoked_at IS NULL`,[this.organisationId,ids]);
  }

  async publishProposal(client,plan,before,next,actor) {
    const participants=(await client.query(`SELECT p.id,p.name,p.email,d.id AS decision_id,d.decision,d.selected_option_id,d.terms_version,d.comment
      FROM twe.proposal_participants p LEFT JOIN twe.proposal_participant_decisions d
      ON d.organisation_id=p.organisation_id AND d.plan_id=p.plan_id AND d.revision_id=p.revision_id AND d.participant_id=p.id
      WHERE p.organisation_id=$1 AND p.plan_id=$2 AND p.revision_id=$3 ORDER BY p.created_at,lower(p.name),p.id`,[this.organisationId,plan.id,plan.approved_revision_id])).rows;
    const priorShares=await this.lockShares(client,"proposal_shares",plan.id,plan.approved_revision_id);
    if(participants.length&&!this.proposalDelivery)throw new TravelPlanError(503,"service_unavailable","Updated proposal delivery is not available.");
    const impact=proposalAmendmentImpact(before,next);
    const carry=plan.status==="accepted"&&!impact.material&&participants.every(item=>item.decision==="accepted");
    const status=carry?"accepted":"approved";
    const clientUpdatedAt=(await client.query(`UPDATE twe.travel_plans SET approved_revision_id=draft_revision_id,amendment_status=NULL,amendment_base_revision_id=NULL,
      status=$3,title=$4,destination=$5,start_date=$6,end_date=$7,currency=$8,client_updated_at=now(),updated_by=$9,updated_at=now()
      WHERE organisation_id=$1 AND id=$2 RETURNING client_updated_at`,[this.organisationId,plan.id,status,next.trip.title,next.trip.destination,next.trip.startDate,next.trip.endDate,next.trip.currency,actor.id])).rows[0].client_updated_at;
    if(!participants.length) {
      await this.revokeShares(client,"proposal_shares",priorShares.map(share=>share.id));
      return {status,clientUpdatedAt,acceptanceRequired:impact.material,notificationsQueued:0};
    }
    const mapped=[];
    for(const item of participants) {
      const participantId=randomUUID();mapped.push({...item,id:participantId});
      await client.query("INSERT INTO twe.proposal_participants(id,organisation_id,plan_id,revision_id,email,name) VALUES($1,$2,$3,$4,$5,$6)",[participantId,this.organisationId,plan.id,plan.draft_revision_id,item.email,item.name]);
      if(carry)await client.query(`INSERT INTO twe.proposal_participant_decisions
        (id,organisation_id,plan_id,revision_id,participant_id,decision,selected_option_id,terms_version,comment,carried_from_decision_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[randomUUID(),this.organisationId,plan.id,plan.draft_revision_id,participantId,item.decision,item.selected_option_id,item.terms_version,item.comment,item.decision_id]);
    }
    // A carried acceptance keeps the terms the clients accepted; otherwise the
    // updated proposal takes the Terms page as it is published now.
    const accepted=carry?(await client.query("SELECT terms_version AS version,terms_text AS text FROM twe.proposal_terms_snapshots WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3",
      [this.organisationId,plan.id,plan.approved_revision_id])).rows[0]:null;
    const terms=accepted||await publishedProposalTerms(client,this.organisationId);
    await client.query("INSERT INTO twe.proposal_terms_snapshots(organisation_id,plan_id,revision_id,terms_version,terms_text) VALUES($1,$2,$3,$4,$5)",[this.organisationId,plan.id,plan.draft_revision_id,terms.version,terms.text]);
    const published={...plan,status,approved_revision_id:plan.draft_revision_id,destination:next.trip.destination};
    const environment=this.proposalDelivery.config.environment;
    const carried=new Map(),emails=new Set(mapped.map(item=>item.email));
    for(const share of priorShares)if(share.environment===environment&&emails.has(share.recipient_email)&&!carried.has(share.recipient_email))carried.set(share.recipient_email,share);
    const kept=new Set([...carried.values()].map(share=>share.id));
    await this.revokeShares(client,"proposal_shares",priorShares.filter(share=>!kept.has(share.id)).map(share=>share.id));
    for(const item of mapped) {
      const prior=carried.get(item.email);
      if(prior)await this.proposalDelivery.refreshShare(client,published,item,prior);
      else await this.proposalDelivery.createShare(client,published,item,actor,priorShares.find(share=>share.recipient_email===item.email)||null);
    }
    return {status,clientUpdatedAt,acceptanceRequired:!carry,notificationsQueued:mapped.length};
  }

  async publishPack(client,plan,next,actor) {
    const recipients=await this.lockShares(client,"travel_pack_shares",plan.id,plan.approved_revision_id);
    if(recipients.length&&!this.packDelivery)throw new TravelPlanError(503,"service_unavailable","Updated Travel Pack delivery is not available.");
    const clientUpdatedAt=(await client.query(`UPDATE twe.travel_plans SET approved_revision_id=draft_revision_id,amendment_status=NULL,amendment_base_revision_id=NULL,
      title=$3,destination=$4,start_date=$5,end_date=$6,currency=$7,client_updated_at=now(),updated_by=$8,updated_at=now()
      WHERE organisation_id=$1 AND id=$2 RETURNING client_updated_at`,[this.organisationId,plan.id,next.trip.title,next.trip.destination,next.trip.startDate,next.trip.endDate,next.trip.currency,actor.id])).rows[0].client_updated_at;
    await client.query(`INSERT INTO twe.travel_pack_document_grants(organisation_id,plan_id,revision_id,document_id,recipient_email,granted_by)
      SELECT organisation_id,plan_id,$3,document_id,recipient_email,$4 FROM twe.travel_pack_document_grants
      WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$5 ON CONFLICT DO NOTHING`,[this.organisationId,plan.id,plan.draft_revision_id,actor.id,plan.approved_revision_id]);
    const published={...plan,approved_revision_id:plan.draft_revision_id,destination:next.trip.destination};
    const expiresAt=travelPackExpiresAt(next.trip.endDate);
    for(const item of recipients) {
      const recipient={name:item.recipient_name,email:item.recipient_email};
      if(item.environment===this.packDelivery.environment)await this.packDelivery.refreshShare(client,published,recipient,next.trip.endDate,expiresAt,item);
      else {
        await this.revokeShares(client,"travel_pack_shares",[item.id]);
        await this.packDelivery.createShare(client,published,recipient,next.trip.endDate,expiresAt,actor,item);
      }
    }
    return {status:plan.status,clientUpdatedAt,acceptanceRequired:false,notificationsQueued:recipients.length};
  }
}
