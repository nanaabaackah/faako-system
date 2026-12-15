import { randomUUID, randomInt, createHmac, timingSafeEqual } from "node:crypto";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { TravelPlanError, travelPlanBodySchema } from "./schema.js";
import { ProposalDecisions } from "./proposal-decisions.js";
import { proposalVerificationTemplate } from "../notifications/enquiry-template.js";

const unavailable=()=>new TravelPlanError(404,"not_found","This proposal link is unavailable or expired.");
const invalid=()=>new TravelPlanError(400,"validation_error","The verification code is invalid or expired.");
const limited=()=>new TravelPlanError(429,"rate_limited","Please wait before requesting another code, or contact Travel With Ease.");
const testMailbox="testing@travelwitheasegh.com";

export function readProposalClientSettings(env=process.env) {
  const version=env.TWE_PROPOSAL_TERMS_VERSION?.trim();
  const text=env.TWE_PROPOSAL_TERMS_TEXT?.trim();
  if (env.TWE_PROPOSAL_CLIENT_ENABLED !== "true") return null;
  if (!version || version.length>80 || !text || text.length>12000) throw new Error("Approved proposal terms and version are required.");
  return Object.freeze({version,text});
}

export function codeMac(key,shareId,challengeId,code) {
  return createHmac("sha256",key).update(JSON.stringify(["twe-proposal-mailbox-v1",shareId,challengeId,code])).digest("hex");
}
export function matchesCode(key,shareId,challengeId,code,expected) {
  if (!/^[0-9]{8}$/.test(code || "") || !/^[0-9a-f]{64}$/.test(expected || "")) return false;
  return timingSafeEqual(Buffer.from(codeMac(key,shareId,challengeId,code),"hex"),Buffer.from(expected,"hex"));
}
const pick=(item,keys)=>Object.fromEntries(keys.filter(key=>item[key]!==undefined).map(key=>[key,item[key]]));
// Explicit customer projection: no roster, document identifiers, media identifiers,
// booking references, internal supplier notes or hidden sections.
export function projectProposal(raw) {
  const body=travelPlanBodySchema.parse(raw);
  const sections=body.sections.filter(section=>section.visible && section.type!=="documents").map(section=>{
    const c=section.content;
    let content;
    switch(section.type) {
      case "overview": content=pick(c,["summary","highlights"]); break;
      case "itinerary": content={days:c.days.map(day=>({...pick(day,["day","date","title","summary"]),experiences:day.experiences.map(item=>pick(item,["heading","text"]))}))}; break;
      case "flights": content={items:c.items.map(item=>pick(item,["carrier","flightNumber","departure","arrival","cabin"]))}; break;
      case "accommodation": content={items:c.items.map(item=>pick(item,["name","location","checkIn","checkOut","room"]))}; break;
      case "budget": content={...pick(c,["currency","basis"]),options:c.options.map(option=>({...pick(option,["id","name","description","recommended","totalMinor"]),lines:option.lines.map(line=>pick(line,["label","amountMinor","quantity"]))}))}; break;
      case "dining": case "transportation": case "recommendations": content={items:c.items.map(item=>pick(item,["heading","text"]))}; break;
      case "inclusions": content=pick(c,["included","excluded"]); break;
      case "requirements": case "packing": content={groups:c.groups.map(group=>({title:group.title,items:group.items.map(item=>pick(item,["label","required"]))}))}; break;
      case "safety": content=pick(c,["emergency","guidance"]); break;
      default: return null;
    }
    return {...pick(section,["id","type","title","layout"]),content};
  }).filter(Boolean);
  return {trip:pick(body.trip,["title","destination","startDate","endDate","currency"]),cover:pick(body.cover,["layout","headline","subheading"]),sections,closing:body.closing.visible?pick(body.closing,["heading","message"]):null};
}
export class ProposalClient {
  constructor(pool,organisationId,environment,capabilities,key,sender) {
    Object.assign(this,{pool,organisationId,environment,capabilities,key,sender});
  }
  async access(client,link,proof=null) {
    const shareId=this.capabilities.shareId(link);
    if (!shareId) throw unavailable();
    const lookup=(await client.query("SELECT plan_id FROM twe.proposal_shares WHERE organisation_id=$1 AND environment=$2 AND id=$3",[this.organisationId,this.environment,shareId])).rows[0];
    if (!lookup) throw unavailable();
    const plan=(await client.query("SELECT id,stage,status,approved_revision_id FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE",[this.organisationId,lookup.plan_id])).rows[0];
    if (!plan || plan.stage!=="proposal" || !["sent","viewed","accepted","declined"].includes(plan.status)) throw unavailable();
    const share=(await client.query("SELECT * FROM twe.proposal_shares WHERE organisation_id=$1 AND environment=$2 AND id=$3 AND plan_id=$4 AND revision_id=$5 AND revoked_at IS NULL AND expires_at>now() FOR UPDATE",[this.organisationId,this.environment,shareId,plan.id,plan.approved_revision_id])).rows[0];
    if (!share || !this.capabilities.verifyLink(share,link) || (proof!==null && !this.capabilities.verifyRecipient(share,proof))) throw unavailable();
    const terms=(await client.query("SELECT terms_version,terms_text FROM twe.proposal_terms_snapshots WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
    if (!terms) throw unavailable();
    return {plan,share,terms};
  }
  async requestCode(link,requestId) {
    const code=String(randomInt(0,100000000)).padStart(8,"0");
    const challengeId=randomUUID(), messageId=randomUUID();
    const queued=await transaction(this.pool,async client=>{
      const {share,plan}=await this.access(client,link);
      const prior=(await client.query("SELECT send_count,issued_at>now()-interval '1 minute' AS cooling_down FROM twe.proposal_verifications WHERE organisation_id=$1 AND share_id=$2",[this.organisationId,share.id])).rows[0];
      if (prior?.cooling_down || prior?.send_count>=10) throw limited();
      const recipient=this.environment==="production"?share.recipient_email:testMailbox;
      const payload=proposalVerificationTemplate({code,staging:this.environment!=="production"});
      await client.query(`INSERT INTO twe.proposal_verifications(organisation_id,share_id,challenge_id,code_mac,expires_at,send_count)
        VALUES($1,$2,$3,$4,now()+interval '10 minutes',1)
        ON CONFLICT(organisation_id,share_id) DO UPDATE SET challenge_id=EXCLUDED.challenge_id,code_mac=EXCLUDED.code_mac,issued_at=now(),expires_at=EXCLUDED.expires_at,send_count=twe.proposal_verifications.send_count+1,attempts=0`,[this.organisationId,share.id,challengeId,codeMac(this.key,share.id,challengeId,code)]);
      await client.query("INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,template_key,subject) VALUES($1,$2,$3,'travel_plan',$4,$5,'proposal-verification',$6)",[messageId,this.organisationId,this.environment,plan.id,recipient,payload.subject]);
      await appendAudit(client,{organisationId:this.organisationId,action:"travel_plan.proposal_verification_requested",recordId:share.participant_id,requestId});
      return {recipient,payload,shareId:share.id};
    });
    try {
      const providerId=await this.sender.sendMessage({from:this.sender.config.from,to:[queued.recipient],...queued.payload},"twe-"+this.environment+"-proposal-verification-"+challengeId);
      await this.pool.query("UPDATE twe.communication_messages SET provider_id=$3,status=CASE WHEN status='queued' THEN 'sent' ELSE status END,updated_at=now(),status_updated_at=CASE WHEN status='queued' THEN now() ELSE status_updated_at END WHERE organisation_id=$1 AND id=$2",[this.organisationId,messageId,providerId]);
    } catch {
      // A provider timeout may be ambiguous; do not resend under a new key or
      // persist a raw code. The user can request another code after cooldown.
      await this.pool.query("UPDATE twe.communication_messages SET status='failed',last_error_code='verification_delivery_unconfirmed',updated_at=now(),status_updated_at=now() WHERE organisation_id=$1 AND id=$2 AND provider_id IS NULL",[this.organisationId,messageId]);
      throw new TravelPlanError(503,"service_unavailable","Verification delivery could not be confirmed. Please wait a minute before trying again.");
    }
    return {sent:true,retryAfterSeconds:60};
  }
  async verifyCode(link,code,requestId) {
    const result=await transaction(this.pool,async client=>{
      const {share}=await this.access(client,link);
      const row=(await client.query("SELECT *,expires_at>now() AS active FROM twe.proposal_verifications WHERE organisation_id=$1 AND share_id=$2 FOR UPDATE",[this.organisationId,share.id])).rows[0];
      if (!row?.active || !row.code_mac || row.attempts>=5) return null;
      const match=matchesCode(this.key,share.id,row.challenge_id,code,row.code_mac);
      await client.query("UPDATE twe.proposal_verifications SET attempts=attempts+1,code_mac=CASE WHEN $3 OR attempts+1>=5 THEN NULL ELSE code_mac END WHERE organisation_id=$1 AND share_id=$2",[this.organisationId,share.id,match]);
      // Return failure instead of throwing within the transaction, so failed
      // attempts persist and cannot be bypassed with repeated requests.
      if (!match) return null;
      await appendAudit(client,{organisationId:this.organisationId,action:"travel_plan.proposal_recipient_verified",recordId:share.participant_id,requestId});
      return {proof:this.capabilities.issueVerifiedRecipient(share)};
    });
    if (!result) throw invalid();
    return result;
  }
  async view(link,proof) {
    return transaction(this.pool,async client=>{
      const {plan,share,terms}=await this.access(client,link,proof);
      const revision=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
      if (!revision) throw unavailable();
      const prior=(await client.query("SELECT decision,selected_option_id,created_at FROM twe.proposal_participant_decisions WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3 AND participant_id=$4",[this.organisationId,plan.id,share.revision_id,share.participant_id])).rows[0];
      await client.query("UPDATE twe.proposal_shares SET first_viewed_at=COALESCE(first_viewed_at,now()),last_viewed_at=now() WHERE organisation_id=$1 AND id=$2",[this.organisationId,share.id]);
      if(plan.status==="sent") await client.query("UPDATE twe.travel_plans SET status='viewed',updated_at=now() WHERE organisation_id=$1 AND id=$2",[this.organisationId,plan.id]);
      return {proposal:projectProposal(revision.body),terms:{version:terms.terms_version,text:terms.terms_text},decision:prior?{decision:prior.decision,selectedOptionId:prior.selected_option_id,decidedAt:prior.created_at}:null};
    });
  }
  async decide(link,proof,input,requestId) {
    const version=await transaction(this.pool,async client=>(await this.access(client,link,proof)).terms.terms_version);
    return new ProposalDecisions(this.pool,this.organisationId,this.environment,this.capabilities,version).decide(link,proof,input,requestId);
  }
}
