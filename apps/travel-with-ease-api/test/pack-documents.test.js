import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {allowedDocument,checkedDocumentBytes,readTravelDocumentConfig,PackDocuments} from "../src/travel-plans/pack-documents.js";
const id="10000000-0000-4000-8000-000000000001";
const bytes=Buffer.from("synthetic document");
const entry={id,documentId:id,label:"Booking",classification:"standard"};
const record={id,classification:"standard",status:"available",mime_type:"application/pdf",byte_size:bytes.length,checksum_sha256:createHash("sha256").update(bytes).digest("hex")};
test("document must be assigned, available, correctly classified and integrity checked",()=>{
  assert.equal(allowedDocument(entry,record),true);
  assert.equal(allowedDocument({...entry,classification:"sensitive"},{...record,classification:"sensitive"}),false);
  for(const patch of [{id:"other"},{classification:"sensitive"},{status:"quarantined"},{revoked_at:new Date()},{mime_type:"text/html"},{byte_size:0}])assert.equal(allowedDocument(entry,{...record,...patch}),false);
  assert.equal(checkedDocumentBytes(bytes,record),bytes);
  assert.throws(()=>checkedDocumentBytes(Buffer.from("wrong"),record),{status:404});
  assert.equal(readTravelDocumentConfig({}),null);
  assert.throws(()=>readTravelDocumentConfig({TWE_DOCUMENT_R2_ACCOUNT_ID:"invalid"}));
});
test("recipient permission query is scoped to plan, revision, tenant and email",async()=>{
  const body={schemaVersion:1,trip:{title:"Trip",destination:"Accra",startDate:"2027-01-01",endDate:"2027-01-02",currency:"GHS"},cover:{layout:"classic",headline:"Trip"},sections:[{id,type:"documents",title:"Documents",layout:"classic",visible:true,content:{items:[entry]}}],closing:{heading:"Enjoy",message:"Safe travels"}};
  const share={plan_id:id,revision_id:id,recipient_email:"traveller@example.com"};
  const client={query:async(sql,params)=>{assert.match(sql,/recipient_email=\$4/);assert.deepEqual(params,[id,id,id,share.recipient_email,[id]]);return {rows:[record]};}};
  const service=new PackDocuments(id,{read:async()=>bytes});
  const list=await service.list(client,share,body);
  assert.equal(list[0].id,id);
  assert.equal(list[0].object_key,undefined);
  assert.equal(list[0].checksum_sha256,undefined);
  assert.equal((await service.download(client,share,body,id)).bytes,bytes);
  await assert.rejects(service.download({query:async()=>({rows:[]})},share,body,id),{status:404});
});
