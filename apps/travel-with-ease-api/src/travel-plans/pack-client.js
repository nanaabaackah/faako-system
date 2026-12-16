import { transaction } from "../db/database.js";
import { PackDocuments } from "./pack-documents.js";
import { appendAudit } from "../audit.js";
import { TravelPlanError,travelPlanBodySchema } from "./schema.js";
import { RecipientVerification } from "./recipient-verification.js";
import { projectProposal } from "./proposal-client.js";
import { TravelPlanPayments } from "./payments.js";
import { canDispatchPack } from "./pack-outbox.js";

const unavailable=()=>new TravelPlanError(404,"not_found","This travel pack link is unavailable or expired.");
export function projectTravelPack(raw) {
  const body=travelPlanBodySchema.parse(raw);
  // Do not release private files or shared booking references before the
  // document permission model is available. No incomplete pack is sent.
  if (body.sections.some(section=>section.visible&&section.type==="documents"&&section.content.items.length)) throw unavailable();
  return projectProposal(body);
}
export class TravelPackClient extends RecipientVerification {
  constructor(pool,organisationId,environment,capabilities,key,sender,documentStore=null) {
    super(pool,organisationId,environment,capabilities,key,sender,"pack");
    this.documents=new PackDocuments(organisationId,documentStore);
  }
  async access(client,link,proof=null) {
    const shareId=this.capabilities.shareId(link);
    if (!shareId) throw unavailable();
    const lookup=(await client.query("SELECT plan_id FROM twe.travel_pack_shares WHERE organisation_id=$1 AND environment=$2 AND id=$3",[this.organisationId,this.environment,shareId])).rows[0];
    if (!lookup) throw unavailable();
    const plan=(await client.query("SELECT id,stage,status,approved_revision_id,archived_at FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE",[this.organisationId,lookup.plan_id])).rows[0];
    if (!plan || plan.stage!=="pack" || !["approved","delivered"].includes(plan.status)) throw unavailable();
    const share=(await client.query(`SELECT s.*,s.trip_end_date::text AS trip_end_date FROM twe.travel_pack_shares s
      JOIN twe.communication_messages m ON m.organisation_id=s.organisation_id AND m.id=s.client_message_id
      WHERE s.organisation_id=$1 AND s.environment=$2 AND s.id=$3 AND s.plan_id=$4 AND s.revision_id=$5
      AND s.revoked_at IS NULL AND s.expires_at>now() AND s.first_sent_at IS NOT NULL FOR UPDATE OF s`,[this.organisationId,this.environment,shareId,plan.id,plan.approved_revision_id])).rows[0];
    if (!share || !this.capabilities.verifyLink(share,link)) throw unavailable();
    if (proof!==null && !this.capabilities.verifyRecipient(share,proof)) throw new TravelPlanError(401,"verification_required","Verify your email to open this travel pack.");
    const {summary}=await new TravelPlanPayments(this.pool,this.organisationId).state(client,plan.id);
    if (!canDispatchPack(plan,summary,share)) throw unavailable();
    return {plan,share};
  }
  async download(link,proof,entryId,requestId) {
    if (typeof proof!=="string" || !proof) throw new TravelPlanError(401,"verification_required","Verify your email to open this travel pack.");
    return transaction(this.pool,async client=>{
      const {plan,share}=await this.access(client,link,proof);
      const revision=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
      if(!revision)throw unavailable();
      const result=await this.documents.download(client,share,revision.body,entryId);
      await appendAudit(client,{organisationId:this.organisationId,action:"travel_plan.pack_document_downloaded",recordId:result.documentId,requestId});
      return result;
    });
  }
  async view(link,proof) {
    if (typeof proof!=="string" || !proof) throw new TravelPlanError(401,"verification_required","Verify your email to open this travel pack.");
    return transaction(this.pool,async client=>{
      const {plan,share}=await this.access(client,link,proof);
      const revision=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
      if (!revision) throw unavailable();
      const documents=await this.documents.list(client,share,revision.body);
      return {pack:projectTravelPack(revision.body),documents,preparedFor:share.recipient_name,expiresAt:share.expires_at};
    });
  }
}
