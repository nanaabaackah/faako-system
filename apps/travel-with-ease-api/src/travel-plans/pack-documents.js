import { createHash } from "node:crypto";
import { GetObjectCommand,PutObjectCommand,S3Client } from "@aws-sdk/client-s3";
import { validateEnvironment } from "../config.js";
import { TravelPlanError,travelPlanBodySchema } from "./schema.js";

const denied=()=>new TravelPlanError(404,"not_found","Document unavailable.");
const mimeTypes=new Set(["application/pdf","image/jpeg","image/png"]);
const maxBytes=25*1024*1024;
export function visiblePackDocuments(raw) {
  const body=travelPlanBodySchema.parse(raw);
  return body.sections.filter(s=>s.visible&&s.type==="documents").flatMap(s=>s.content.items);
}
export function allowedDocument(entry,record) {
  return Boolean(entry&&record&&entry.documentId===record.id&&entry.classification==="standard"&&record.classification==="standard"&&record.status==="available"&&!record.revoked_at&&mimeTypes.has(record.mime_type)&&Number.isInteger(record.byte_size)&&record.byte_size>0&&record.byte_size<=maxBytes);
}
export function readTravelDocumentConfig(env=process.env) {
  const names=["TWE_DOCUMENT_R2_ACCOUNT_ID","TWE_DOCUMENT_R2_ACCESS_KEY_ID","TWE_DOCUMENT_R2_SECRET_ACCESS_KEY","TWE_DOCUMENT_R2_PRIVATE_BUCKET"];
  if (!names.some(name=>env[name])) return null;
  const environment=validateEnvironment(env.APP_ENV||"development",env.NODE_ENV);
  if(names.some(name=>!env[name])||!(/^[a-f0-9]{32}$/).test(env[names[0]])||!new RegExp("^twe-"+environment+"-documents(?:-[a-z0-9-]+)?$").test(env[names[3]])||env[names[3]]===env.TWE_R2_PRIVATE_BUCKET) throw new Error("Private travel document configuration is invalid.");
  return {accountId:env[names[0]],accessKeyId:env[names[1]],secretAccessKey:env[names[2]],bucket:env[names[3]]};
}
export function checkedDocumentBytes(bytes,record) {
  if(!Buffer.isBuffer(bytes)||bytes.length!==record.byte_size||bytes.length>maxBytes||createHash("sha256").update(bytes).digest("hex")!==record.checksum_sha256)throw denied();
  return bytes;
}
export class PrivateTravelDocumentStore {
  constructor(config) {
    this.bucket=config.bucket;
    this.client=new S3Client({region:"auto",endpoint:"https://"+config.accountId+".r2.cloudflarestorage.com",credentials:{accessKeyId:config.accessKeyId,secretAccessKey:config.secretAccessKey},maxAttempts:1});
  }
  async write({objectKey,mimeType,bytes}) {
    if(!/^travel-documents\/[a-f0-9-]+\/[a-f0-9-]+$/.test(objectKey)||!mimeTypes.has(mimeType)||!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>10*1024*1024)throw denied();
    await this.client.send(new PutObjectCommand({Bucket:this.bucket,Key:objectKey,Body:bytes,ContentType:mimeType,ContentLength:bytes.length,CacheControl:"private, no-store",ContentDisposition:"attachment"}),{abortSignal:AbortSignal.timeout(10000)});
  }
  async read(record) {
    if(record.classification!=="standard" || record.status!=="available")throw denied();
    if(record.object_key!=="travel-documents/"+record.organisation_id+"/"+record.id)throw denied();
    const object=await this.client.send(new GetObjectCommand({Bucket:this.bucket,Key:record.object_key}),{abortSignal:AbortSignal.timeout(15000)});
    if(object.ContentLength!==record.byte_size||object.ContentLength>maxBytes){object.Body?.destroy?.();throw denied();}
    const chunks=[];let length=0;
    try {
      for await(const chunk of object.Body){
        const buffer=Buffer.from(chunk);length+=buffer.length;
        if(length>record.byte_size||length>maxBytes)throw denied();
        chunks.push(buffer);
      }
    } finally {object.Body?.destroy?.();}
    return checkedDocumentBytes(Buffer.concat(chunks,length),record);
  }
}
export class PackDocuments {
  constructor(organisationId,store) {Object.assign(this,{organisationId,store});}
  async allowed(client,share,body) {
    const entries=visiblePackDocuments(body);
    if(!entries.length)return [];
    if(!this.store)throw denied();
    const ids=[...new Set(entries.map(entry=>entry.documentId))];
    const rows=(await client.query(`SELECT d.id,d.organisation_id,d.object_key,d.file_name,d.mime_type,d.byte_size,d.classification,d.status,d.checksum_sha256,g.revoked_at
      FROM twe.travel_pack_document_grants g JOIN twe.travel_documents d ON d.organisation_id=g.organisation_id AND d.id=g.document_id
      WHERE g.organisation_id=$1 AND g.plan_id=$2 AND g.revision_id=$3 AND g.recipient_email=$4 AND g.revoked_at IS NULL AND d.plan_id=g.plan_id AND d.booking_kind IS NOT NULL AND d.id=ANY($5::uuid[]) AND d.status='available' AND d.classification='standard'`,[this.organisationId,share.plan_id,share.revision_id,share.recipient_email,ids])).rows;
    return entries.flatMap(entry=>{
      const record=rows.find(row=>allowedDocument(entry,row));
      return record?[{entry,record}]:[];
    });
  }
  async list(client,share,body) {
    return (await this.allowed(client,share,body)).map(({entry,record})=>({id:entry.id,label:entry.label,description:entry.description,mimeType:record.mime_type,byteSize:record.byte_size}));
  }
  async download(client,share,body,entryId) {
    const match=(await this.allowed(client,share,body)).find(item=>item.entry.id===entryId);
    if(!match)throw denied();
    const bytes=await this.store.read(match.record);
    return {bytes,mimeType:match.record.mime_type,fileName:match.record.file_name,documentId:match.record.id};
  }
}
