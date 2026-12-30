import { transaction } from "../db/database.js";
import { PackDocuments } from "./pack-documents.js";
import { appendAudit } from "../audit.js";
import { TravelPlanError,travelPlanBodySchema } from "./schema.js";
import { RecipientVerification } from "./recipient-verification.js";
import { projectProposal } from "./proposal-client.js";
import { TravelPlanPayments } from "./payments.js";
import { linkUnavailable } from "./proposal-access.js";
import { canDispatchPack } from "./pack-outbox.js";

const unavailable=reason=>linkUnavailable("This travel pack link is unavailable or expired.",reason);
// Practical details shown only in the verified travel pack, never in a proposal.
const packItemFields={
  flights:["seat","cabinBaggage","holdBaggage","checkIn","policies"],
  accommodation:["checkInTime","checkOutTime","inclusions","phone","email","directionsUrl","arrivalTransfer"],
};
// Only the approved, visible pack may grant access to private photo derivatives.
export function buildPackProjection(raw) {
  const body=travelPlanBodySchema.parse(raw);
  // Do not release private files or shared booking references before the
  // document permission model is available. No incomplete pack is sent.
  if (body.sections.some(section=>section.visible&&section.type==="documents"&&section.content.items.length)) throw unavailable();
  const pack=projectProposal(body,{pack:true});
  const photoRefs=new Map();
  const refsById=new Map();
  const photo=(mediaId,alt,caption)=>{
    if(!mediaId)return undefined;
    if(!refsById.has(mediaId)){
      const ref="photo-"+(photoRefs.size+1);
      refsById.set(mediaId,ref);
      photoRefs.set(ref,mediaId);
    }
    return {ref:refsById.get(mediaId),alt,...(caption?{caption}:{})};
  };
  const photos=media=>(media||[]).map(item=>photo(item.mediaId,item.alt,item.caption));
  const note=(target,source)=>{if(source.clientNotes)target.clientNotes=source.clientNotes;};
  if(body.packDetails)pack.packDetails=Object.fromEntries(Object.entries(body.packDetails)
    .filter(([,value])=>Array.isArray(value)?value.length:Boolean(value))
    .map(([key,value])=>[key,key==="facts"?value.map(({label,value:text})=>({label,value:text})):value]));
  if(body.trip.travellerCount)pack.trip.travellerCount=body.trip.travellerCount;
  if(body.cover.heroMediaId)pack.cover.photo=photo(body.cover.heroMediaId,body.trip.destination);
  if(pack.closing&&body.closing.mediaId)pack.closing.photo=photo(body.closing.mediaId,"Travel memories");
  const visibleSections=new Map(body.sections.filter(section=>section.visible).map(section=>[section.id,section]));
  for(const section of pack.sections){
    const source=visibleSections.get(section.id);
    note(section,source);
    if(source.summary)section.summary=source.summary;
    if(section.type==="itinerary"){
      section.content.days.forEach((day,index)=>{
        const original=source.content.days[index];
        note(day,original);
        day.photos=photos(original.media);
        day.experiences.forEach((experience,i)=>{
          const detail=original.experiences[i];
          for(const field of ["time","pickup","estimatedCost","clientNotes"])if(detail[field])experience[field]=detail[field];
        });
      });
    }
    if(["flights","accommodation","dining","transportation","recommendations"].includes(section.type)){
      section.content.items.forEach((item,index)=>{
        const original=source.content.items[index];
        note(item,original);
        if(original.media?.length)item.photos=photos(original.media);
        for(const field of packItemFields[section.type]||[])if(original[field]!==undefined&&original[field]!==""&&!(Array.isArray(original[field])&&!original[field].length))item[field]=original[field];
        // A booking reference reaches the traveller only when staff chose to show it.
        if(original.showBookingReference&&original.bookingReference)item.bookingReference=original.bookingReference;
        // A group flight lists every filled seat; it replaces the older single seat.
        const seats=section.type==="flights"?(original.seats||[]).filter(Boolean):[];
        if(seats.length){item.seats=seats;delete item.seat;}
      });
    }
  }
  // Empty optional sections don't earn a heading or contents entry.
  pack.sections=pack.sections.filter(({type,content:c,clientNotes})=>clientNotes||
    (["flights","accommodation","dining","transportation","recommendations"].includes(type)?c.items.length:
      ["requirements","packing"].includes(type)?c.groups.some(group=>group.items.length):
      type==="inclusions"?c.included.length||c.excluded.length:
      type==="safety"?c.emergency.length||c.guidance.length||c.dos?.length||c.donts?.length:
      ["essentials","spending"].includes(type)?c.items.length:true));
  return {pack,photoRefs};
}
export function projectTravelPack(raw) {return buildPackProjection(raw).pack;}
export class TravelPackClient extends RecipientVerification {
  constructor(pool,organisationId,environment,capabilities,key,sender,documentStore=null,mediaService=null) {
    super(pool,organisationId,environment,capabilities,key,sender,"pack");
    this.documents=new PackDocuments(organisationId,documentStore);
    this.mediaService=mediaService;
  }
  async access(client,link,proof=null) {
    const shareId=this.capabilities.shareId(link);
    if (!shareId) throw unavailable("malformed");
    const lookup=(await client.query("SELECT plan_id FROM twe.travel_pack_shares WHERE organisation_id=$1 AND environment=$2 AND id=$3",[this.organisationId,this.environment,shareId])).rows[0];
    if (!lookup) throw unavailable("not_found");
    const plan=(await client.query("SELECT id,stage,status,approved_revision_id,archived_at,client_updated_at,destination FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE",[this.organisationId,lookup.plan_id])).rows[0];
    if (!plan || plan.stage!=="pack" || !["approved","delivered"].includes(plan.status)) throw unavailable("plan_status");
    const share=(await client.query(`SELECT s.*,s.trip_end_date::text AS trip_end_date,s.expires_at>now() AS active FROM twe.travel_pack_shares s
      WHERE s.organisation_id=$1 AND s.environment=$2 AND s.id=$3 AND s.plan_id=$4 FOR UPDATE OF s`,[this.organisationId,this.environment,shareId,plan.id])).rows[0];
    if (!share) throw unavailable("not_found");
    if (share.revoked_at) throw unavailable("revoked");
    if (!share.active) throw unavailable("expired");
    if (share.revision_id!==plan.approved_revision_id) throw unavailable("revision");
    if (!share.first_sent_at) throw unavailable("not_sent");
    if (!this.capabilities.verifyLink(share,link)) {
      // Links issued before stable links were signed for one revision and trip
      // end. Accept one only if we signed it for this share and recipient.
      const earlier=this.capabilities.isLegacyLink(link)
        ?(await client.query("SELECT id AS revision_id,body->'trip'->>'endDate' AS trip_end_date FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND stage='pack'",[this.organisationId,plan.id])).rows:[];
      if (!this.capabilities.verifyEarlierLink(share,link,earlier)) throw unavailable("signature");
    }
    if (proof!==null && !this.capabilities.verifyRecipient(share,proof)) throw new TravelPlanError(401,"verification_required","Verify your email to open this travel pack.");
    const {summary}=await new TravelPlanPayments(this.pool,this.organisationId).state(client,plan.id);
    if (!canDispatchPack(plan,summary,share)) throw unavailable("payment");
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
  async image(link,proof,imageRef) {
    if(typeof proof!=="string"||!proof)throw new TravelPlanError(401,"verification_required","Verify your email to open this travel pack.");
    const mediaId=await transaction(this.pool,async client=>{
      const {plan,share}=await this.access(client,link,proof);
      const revision=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
      if(!revision)throw unavailable();
      const id=buildPackProjection(revision.body).photoRefs.get(imageRef);
      if(!id)throw unavailable();
      return id;
    });
    if(!this.mediaService)throw unavailable();
    const bytes=await this.mediaService.packPhoto(mediaId);
    if(!bytes)throw unavailable();
    return bytes;
  }
  // Feedback inside the pack: the verified pack session identifies the
  // traveller, so no feedback link is needed here.
  async feedback(link,proof) {
    if (!this.feedbackRepository) throw unavailable();
    if (typeof proof!=="string" || !proof) throw new TravelPlanError(401,"verification_required","Verify your email to open this travel pack.");
    return transaction(this.pool,async client=>{
      const {plan,share}=await this.access(client,link,proof);
      return this.feedbackRepository.packState(client,plan,share);
    });
  }
  async submitFeedback(link,proof,input,requestId) {
    if (!this.feedbackRepository) throw unavailable();
    if (typeof proof!=="string" || !proof) throw new TravelPlanError(401,"verification_required","Verify your email to open this travel pack.");
    return transaction(this.pool,async client=>{
      const {plan,share}=await this.access(client,link,proof);
      return this.feedbackRepository.submitFromPack(client,plan,share,input,requestId);
    });
  }
  async view(link,proof) {
    if (typeof proof!=="string" || !proof) throw new TravelPlanError(401,"verification_required","Verify your email to open this travel pack.");
    return transaction(this.pool,async client=>{
      const {plan,share}=await this.access(client,link,proof);
      const revision=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
      if (!revision) throw unavailable();
      const documents=await this.documents.list(client,share,revision.body);
      return {pack:projectTravelPack(revision.body),documents,preparedFor:share.recipient_name,expiresAt:share.expires_at,updatedAt:plan.client_updated_at};
    });
  }
}
