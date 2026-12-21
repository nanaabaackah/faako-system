import { RecipientVerification } from "./recipient-verification.js";
export { codeMac, matchesCode } from "./recipient-verification.js";
import { transaction } from "../db/database.js";
import { TravelPlanError, travelPlanBodySchema } from "./schema.js";
import { ProposalDecisions } from "./proposal-decisions.js";

const unavailable=()=>new TravelPlanError(404,"not_found","This proposal link is unavailable or expired.");

export function readProposalClientSettings(env=process.env) {
  const version=env.TWE_PROPOSAL_TERMS_VERSION?.trim();
  const text=env.TWE_PROPOSAL_TERMS_TEXT?.trim();
  if (env.TWE_PROPOSAL_CLIENT_ENABLED !== "true") return null;
  if (!version || version.length>80 || !text || text.length>12000) throw new Error("Approved proposal terms and version are required.");
  return Object.freeze({version,text});
}

const pick=(item,keys)=>Object.fromEntries(keys.filter(key=>item[key]!==undefined).map(key=>[key,item[key]]));
// Explicit customer projection: no roster, document identifiers, media identifiers,
// booking references, internal supplier notes or hidden sections.
// The trip spending budget is a pack-only section.
export function projectProposal(raw,{pack=false}={}) {
  const body=travelPlanBodySchema.parse(raw);
  const sections=body.sections.filter(section=>section.visible && section.type!=="documents" && (pack || section.type!=="spending")).map(section=>{
    const c=section.content;
    let content;
    switch(section.type) {
      case "overview": content=pick(c,["summary","highlights"]); break;
      case "itinerary": content={days:c.days.map(day=>({...pick(day,["day","date","title","summary","city"]),experiences:day.experiences.map(item=>pick(item,["heading","text"]))}))}; break;
      case "flights": content={items:c.items.map(item=>pick(item,["carrier","flightNumber","departure","arrival","cabin","direction","stops"]))}; break;
      case "accommodation": content={items:c.items.map(item=>pick(item,["name","location","checkIn","checkOut","room"]))}; break;
      case "budget": content={...pick(c,["currency","basis"]),options:c.options.map(option=>({...pick(option,["id","name","description","recommended","totalMinor"]),lines:option.lines.map(line=>pick(line,["label","amountMinor","quantity"]))}))}; break;
      case "dining": content={items:c.items.map(item=>pick(item,["heading","text","cuisine","priceLevel"]))}; break;
      case "transportation": case "recommendations": content={items:c.items.map(item=>pick(item,["heading","text"]))}; break;
      case "essentials": content={items:c.items.map(item=>pick(item,["label","value"]))}; break;
      case "spending": content={currency:c.currency,items:c.items.map(item=>pick(item,["category","estimatedMinor","actualMinor","notes"]))}; break;
      case "inclusions": content=pick(c,["included","excluded"]); break;
      case "requirements": case "packing": content={groups:c.groups.map(group=>({title:group.title,items:group.items.map(item=>pick(item,["label","required"]))}))}; break;
      case "safety": content=pick(c,["emergency","guidance","dos","donts"]); break;
      default: return null;
    }
    return {...pick(section,["id","type","title","layout"]),content};
  }).filter(Boolean);
  return {trip:pick(body.trip,["title","destination","startDate","endDate","currency"]),cover:pick(body.cover,["layout","headline","subheading"]),sections,closing:body.closing.visible?pick(body.closing,["heading","message"]):null};
}
export class ProposalClient extends RecipientVerification {
  constructor(pool,organisationId,environment,capabilities,key,sender) {
    super(pool,organisationId,environment,capabilities,key,sender,"proposal");
  }
  async access(client,link,proof=null) {
    const shareId=this.capabilities.shareId(link);
    if (!shareId) throw unavailable();
    const lookup=(await client.query("SELECT plan_id FROM twe.proposal_shares WHERE organisation_id=$1 AND environment=$2 AND id=$3",[this.organisationId,this.environment,shareId])).rows[0];
    if (!lookup) throw unavailable();
    const plan=(await client.query("SELECT id,stage,status,approved_revision_id,client_updated_at FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE",[this.organisationId,lookup.plan_id])).rows[0];
    if (!plan || plan.stage!=="proposal" || !["sent","viewed","accepted","declined"].includes(plan.status)) throw unavailable();
    const share=(await client.query("SELECT * FROM twe.proposal_shares WHERE organisation_id=$1 AND environment=$2 AND id=$3 AND plan_id=$4 AND revision_id=$5 AND revoked_at IS NULL AND expires_at>now() FOR UPDATE",[this.organisationId,this.environment,shareId,plan.id,plan.approved_revision_id])).rows[0];
    if (!share || !this.capabilities.verifyLink(share,link) || (proof!==null && !this.capabilities.verifyRecipient(share,proof))) throw unavailable();
    const terms=(await client.query("SELECT terms_version,terms_text FROM twe.proposal_terms_snapshots WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
    if (!terms) throw unavailable();
    return {plan,share,terms};
  }
  async view(link,proof) {
    return transaction(this.pool,async client=>{
      const {plan,share,terms}=await this.access(client,link,proof);
      const revision=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
      if (!revision) throw unavailable();
      const prior=(await client.query("SELECT decision,selected_option_id,created_at FROM twe.proposal_participant_decisions WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3 AND participant_id=$4",[this.organisationId,plan.id,share.revision_id,share.participant_id])).rows[0];
      await client.query("UPDATE twe.proposal_shares SET first_viewed_at=COALESCE(first_viewed_at,now()),last_viewed_at=now() WHERE organisation_id=$1 AND id=$2",[this.organisationId,share.id]);
      if(plan.status==="sent") await client.query("UPDATE twe.travel_plans SET status='viewed',updated_at=now() WHERE organisation_id=$1 AND id=$2",[this.organisationId,plan.id]);
      return {proposal:projectProposal(revision.body),updatedAt:plan.client_updated_at,terms:{version:terms.terms_version,text:terms.terms_text},decision:prior?{decision:prior.decision,selectedOptionId:prior.selected_option_id,decidedAt:prior.created_at}:null};
    });
  }
  async decide(link,proof,input,requestId) {
    const version=await transaction(this.pool,async client=>(await this.access(client,link,proof)).terms.terms_version);
    return new ProposalDecisions(this.pool,this.organisationId,this.environment,this.capabilities,version).decide(link,proof,input,requestId);
  }
}
