import {createHash,randomUUID} from "node:crypto";
import {z} from "zod";
import {transaction} from "../db/database.js";
import {appendAudit} from "../audit.js";
import {hasPermission} from "../auth/permissions.js";
import {TravelPlanError} from "./schema.js";
import { assertTripOpen } from "./lifecycle.js";

export const maxBookingUploadBytes=10*1024*1024;
export const bookingKinds=["flight","hotel","transfer","activity","booking"];
const extension={"application/pdf":".pdf","image/jpeg":".jpg","image/png":".png"};
const metadata=z.object({kind:z.enum(bookingKinds),label:z.string().trim().min(1).max(120),confirmed:z.literal(true),mimeType:z.enum(["application/pdf","image/jpeg","image/png"])}).strict();
const unavailable=()=>new TravelPlanError(503,"service_unavailable","Secure booking uploads are not available.");
const invalid=message=>new TravelPlanError(400,"validation_error",message);
export function validateBookingUpload(input,bytes){
  const parsed=metadata.safeParse(input);
  if(!parsed.success)throw invalid("Choose a permitted booking category and confirm the document contents.");
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>maxBookingUploadBytes)throw invalid("Choose a file up to 10 MB.");
  const value=parsed.data;
  const signature=value.mimeType==="application/pdf"?bytes.subarray(0,5).equals(Buffer.from("%PDF-")):
    value.mimeType==="image/jpeg"?bytes.subarray(0,3).equals(Buffer.from([255,216,255])):
    bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(!signature)throw invalid("File format does not match its contents.");
  const fileName=(value.label.replace(/[\\/:*?"<>|]/g,"_").split("").map(char=>char.charCodeAt(0)<32?"_":char).join("").trim()||"Booking attachment")+extension[value.mimeType];
  return {...value,fileName,byteSize:bytes.length,checksum:createHash("sha256").update(bytes).digest("hex")};
}
export class BookingAttachments{
  constructor(repository,{store=null,inspection=null}={}){
    Object.assign(this,{repository,store,inspection});
    this.pool=repository.pool;this.organisationId=repository.organisationId;
  }
  get uploadEnabled(){return Boolean(this.store&&this.inspection?.verify);}
  async plan(client,reference,write=false){
    const plan=(await client.query("SELECT id,stage,status FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL "+(write?"FOR UPDATE":"FOR SHARE"),[this.organisationId,reference])).rows[0];
    if(!plan||plan.stage!=="pack")throw new TravelPlanError(404,"not_found","Travel pack not found.");
    return plan;
  }
  async list(reference){
    return transaction(this.pool,async client=>{
      const plan=await this.plan(client,reference);
      const items=(await client.query("SELECT id,file_name,mime_type,byte_size,booking_kind,status FROM twe.travel_documents WHERE organisation_id=$1 AND plan_id=$2 AND classification='standard' AND status='available' ORDER BY created_at DESC LIMIT 100",[this.organisationId,plan.id])).rows;
      return {items,uploadEnabled:this.uploadEnabled&&plan.status==="draft"};
    });
  }
  async upload(reference,input,bytes,actor,requestId,request){
    if(!hasPermission(actor,"plans.documents.write",this.organisationId))throw new TravelPlanError(403,"permission_error","Booking attachment upload requires permission.");
    // No caller-supplied boolean or ordinary Access header is accepted as proof.
    // A deployment-specific trusted inspection verifier must be injected. Until
    // the Gateway architecture passes non-bypass acceptance, no verifier exists.
    if(!this.uploadEnabled)throw unavailable();
    const data=validateBookingUpload(input,bytes);
    if(!await this.inspection.verify({request,actor,checksum:data.checksum,bytes}))throw unavailable();
    const id=randomUUID(),objectKey="travel-documents/"+this.organisationId+"/"+id;
    // Commit pending metadata before storage. A failed or ambiguous upload
    // remains a tracked, inaccessible pending object for operator cleanup.
    const planId=await transaction(this.pool,async client=>{
      const plan=await this.plan(client,reference,true);
      await assertTripOpen(client,this.organisationId,plan.id);
      if(plan.status!=="draft")throw new TravelPlanError(409,"conflict","Edit a draft travel pack.");
      await this.repository.requirePlanningDeposit(client,plan);
      const limit=await client.query("SELECT count(*)::int AS count FROM twe.travel_documents WHERE organisation_id=$1 AND plan_id=$2 AND status<>'deleted'",[this.organisationId,plan.id]);
      if(limit.rows[0].count>=100)throw invalid("The booking attachment limit has been reached.");
      await client.query("INSERT INTO twe.travel_documents(id,organisation_id,plan_id,booking_kind,object_key,file_name,mime_type,byte_size,classification,checksum_sha256,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'standard',$9,$10)",[id,this.organisationId,plan.id,data.kind,objectKey,data.fileName,data.mimeType,data.byteSize,data.checksum,actor.id]);
      return plan.id;
    });
    try{await this.store.write({objectKey,mimeType:data.mimeType,bytes});}catch{throw unavailable();}
    return transaction(this.pool,async client=>{
      const plan=await this.plan(client,reference,true);
      await assertTripOpen(client,this.organisationId,plan.id);
      if(plan.id!==planId||plan.status!=="draft")throw new TravelPlanError(409,"conflict","Pack changed during upload. Contact the administrator.");
      await this.repository.requirePlanningDeposit(client,plan);
      const result=await client.query("UPDATE twe.travel_documents SET status='available' WHERE organisation_id=$1 AND id=$2 AND plan_id=$3 AND status='pending' RETURNING id,file_name,mime_type,byte_size,booking_kind,status",[this.organisationId,id,planId]);
      if(!result.rowCount)throw unavailable();
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.booking_attachment_available",recordId:id,requestId});
      return result.rows[0];
    });
  }
}
