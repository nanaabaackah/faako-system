import { randomUUID, randomInt, createHmac, timingSafeEqual } from "node:crypto";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { TravelPlanError } from "./schema.js";
import { proposalVerificationTemplate } from "../notifications/enquiry-template.js";
import { activeTransactionalCopy } from "../notifications/transactional-templates.js";

const invalid=()=>new TravelPlanError(400,"validation_error","The verification code is invalid or expired.");
const limited=()=>new TravelPlanError(429,"rate_limited","Please wait before requesting another code, or contact Travel With Ease.");
const testMailbox="testing@travelwitheasegh.com";
export function codeMac(key,shareId,challengeId,code) {
  return createHmac("sha256",key).update(JSON.stringify(["twe-proposal-mailbox-v1",shareId,challengeId,code])).digest("hex");
}
export function matchesCode(key,shareId,challengeId,code,expected) {
  if (!/^[0-9]{6}$/.test(code || "") || !/^[0-9a-f]{64}$/.test(expected || "")) return false;
  return timingSafeEqual(Buffer.from(codeMac(key,shareId,challengeId,code),"hex"),Buffer.from(expected,"hex"));
}

export class RecipientVerification {
  constructor(pool,organisationId,environment,capabilities,key,sender,mode) {
    if (!["proposal","pack"].includes(mode)) throw new Error("Invalid recipient verification mode.");
    Object.assign(this,{pool,organisationId,environment,capabilities,key,sender,mode});
    this.verificationTable=mode==="pack"?"twe.travel_pack_verifications":"twe.proposal_verifications";
  }
  async requestCode(link,requestId) {
    const code=String(randomInt(0,1000000)).padStart(6,"0");
    const challengeId=randomUUID(), messageId=randomUUID();
    const queued=await transaction(this.pool,async client=>{
      const {share,plan}=await this.access(client,link);
      const prior=(await client.query(`SELECT send_count,issued_at>now()-interval '1 minute' AS cooling_down,issued_at>now()-interval '24 hours' AS recent FROM ${this.verificationTable} WHERE organisation_id=$1 AND share_id=$2`,[this.organisationId,share.id])).rows[0];
      // At most ten codes per link in a rolling day: the count restarts once a
      // day has passed since the last code, so long-lived pack links cannot
      // permanently lock out a traveller who changes devices.
      if (prior?.cooling_down || (prior?.recent && prior.send_count>=10)) throw limited();
      const recipient=this.environment==="production"?share.recipient_email:testMailbox;
      const copy=await activeTransactionalCopy(client,this.organisationId,this.mode==="pack"?"travel-pack-verification":"proposal-verification");
      const payload=proposalVerificationTemplate({code,staging:this.environment!=="production",pack:this.mode==="pack",name:share.recipient_name||"",destination:plan.destination,copy});
      await client.query(`INSERT INTO ${this.verificationTable}(organisation_id,share_id,challenge_id,code_mac,expires_at,send_count)
        VALUES($1,$2,$3,$4,now()+interval '10 minutes',1)
        ON CONFLICT(organisation_id,share_id) DO UPDATE SET challenge_id=EXCLUDED.challenge_id,code_mac=EXCLUDED.code_mac,issued_at=now(),expires_at=EXCLUDED.expires_at,send_count=CASE WHEN ${this.verificationTable}.issued_at>now()-interval '24 hours' THEN ${this.verificationTable}.send_count+1 ELSE 1 END,attempts=0`,[this.organisationId,share.id,challengeId,codeMac(this.key,share.id,challengeId,code)]);
      await client.query("INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,template_key,subject) VALUES($1,$2,$3,'travel_plan',$4,$5,$6,$7)",[messageId,this.organisationId,this.environment,plan.id,recipient,this.mode==="pack"?"travel-pack-verification":"proposal-verification",payload.subject]);
      await appendAudit(client,{organisationId:this.organisationId,action:"travel_plan."+this.mode+"_verification_requested",recordId:share.participant_id || share.id,requestId});
      return {recipient,payload,shareId:share.id};
    });
    try {
      const providerId=await this.sender.sendMessage({from:this.sender.config.from,to:[queued.recipient],...queued.payload},"twe-"+this.environment+"-"+this.mode+"-verification-"+challengeId);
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
      const row=(await client.query(`SELECT *,expires_at>now() AS active FROM ${this.verificationTable} WHERE organisation_id=$1 AND share_id=$2 FOR UPDATE`,[this.organisationId,share.id])).rows[0];
      if (!row?.active || !row.code_mac || row.attempts>=5) return null;
      const match=matchesCode(this.key,share.id,row.challenge_id,code,row.code_mac);
      await client.query(`UPDATE ${this.verificationTable} SET attempts=attempts+1,code_mac=CASE WHEN $3 OR attempts+1>=5 THEN NULL ELSE code_mac END WHERE organisation_id=$1 AND share_id=$2`,[this.organisationId,share.id,match]);
      // Return failure instead of throwing within the transaction, so failed
      // attempts persist and cannot be bypassed with repeated requests.
      if (!match) return null;
      await appendAudit(client,{organisationId:this.organisationId,action:"travel_plan."+this.mode+"_recipient_verified",recordId:share.participant_id || share.id,requestId});
      return {proof:this.capabilities.issueVerifiedRecipient(share)};
    });
    if (!result) throw invalid();
    return result;
  }
}
