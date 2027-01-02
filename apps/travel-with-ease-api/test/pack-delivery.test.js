import test from "node:test";
import assert from "node:assert/strict";
import {packRecipients,packDeliverySchema,TravelPackDelivery,validatePackDelivery,assertPackLinkAction,validateDocumentAssignments} from "../src/travel-plans/pack-delivery.js";
const id="10000000-0000-4000-8000-000000000001";
const plan={stage:"pack",status:"approved",approved_revision_id:id};
const body={schemaVersion:1,trip:{title:"Trip",destination:"Accra",startDate:"2027-01-10",endDate:"2027-01-20",currency:"GHS"},cover:{layout:"classic",headline:"Trip"},sections:[],closing:{heading:"Travel",message:"Enjoy your trip"}};
test("delivery requires approved pack and confirmed full payment and derives expiry from approved revision",()=>{
  const now=Date.parse("2026-12-15T00:00:00Z");
  assert.equal(validatePackDelivery(plan,{fullyPaid:true},body,now).expiresAt,"2027-01-28T00:00:00.000Z");
  assert.throws(()=>validatePackDelivery(plan,{fullyPaid:false},body,now),{status:409});
  assert.throws(()=>validatePackDelivery({...plan,status:"draft"},{fullyPaid:true},body,now),{status:409});
  // A first send needs approval; resend and regenerate also accept a delivered pack.
  assert.throws(()=>validatePackDelivery({...plan,status:"delivered"},{fullyPaid:true},body,now),{status:409});
  assert.equal(validatePackDelivery({...plan,status:"delivered"},{fullyPaid:true},body,now,["approved","delivered"]).expiresAt,"2027-01-28T00:00:00.000Z");
  assert.throws(()=>validatePackDelivery(plan,{fullyPaid:true},body,Date.parse("2027-01-28T00:00:00Z")),{status:409});
});
test("converted groups use accepted immutable roster and manual packs use confirmed recipient",()=>{
  const group=[{name:"One",email:"one@example.com",decision:"accepted"},{name:"Two",email:"two@example.com",decision:"accepted"}];
  assert.equal(packRecipients(group,undefined,true).length,2);
  assert.throws(()=>packRecipients([{...group[0],decision:"pending"},group[1]],undefined,true),{status:409});
  assert.throws(()=>packRecipients(group,{name:"Other",email:"other@example.com"},true),{status:409});
  assert.throws(()=>packRecipients([],undefined,false),{status:409});
  assert.deepEqual(packRecipients([],packDeliverySchema.parse({expectedVersion:1,recipient:{name:"Traveller",email:"TRAVELLER@example.com"}}).recipient,false),[{name:"Traveller",email:"traveller@example.com"}]);
});
test("delivery stays disabled and is restricted to authorized tenant staff",async()=>{
  const service=new TravelPackDelivery({},"tenant","staging");
  await assert.rejects(service.queue("TP-ABCDEF123456",{},{id,role:"editor",organisationId:"tenant"},"test"),{status:403});
  await assert.rejects(service.queue("TP-ABCDEF123456",{},{id,role:"owner",organisationId:"tenant"},"test"),{status:503});
});

test("pack resend preserves lifetime; expired links cannot be sent again",()=>{const now=Date.now(),share={delivery_status:"sent",expires_at:new Date(now+1000),revoked_at:null};assert.doesNotThrow(()=>assertPackLinkAction(share,"resend",now));assert.throws(()=>assertPackLinkAction(share,"resend",now+1000),{status:409});assert.throws(()=>assertPackLinkAction({...share,revoked_at:new Date(now)},"resend",now),{status:409});assert.doesNotThrow(()=>assertPackLinkAction({...share,revoked_at:new Date(now)},"regenerate",now));assert.throws(()=>assertPackLinkAction({...share,delivery_status:"processing"},"revoke",now),{status:409});});

test("attachments require explicit assignment to approved recipients",()=>{const docs=[{documentId:id}],recipients=[{email:"one@example.com"},{email:"two@example.com"}];const allowed=[{documentId:id,recipientEmails:["one@example.com"]}];assert.deepEqual(validateDocumentAssignments(docs,recipients,allowed),allowed);assert.throws(()=>validateDocumentAssignments(docs,recipients,[]),{status:409});assert.throws(()=>validateDocumentAssignments(docs,recipients,[{documentId:id,recipientEmails:["other@example.com"]}]),{status:409});assert.throws(()=>validateDocumentAssignments(docs,recipients,[{documentId:id,recipientEmails:["one@example.com","one@example.com"]}]),{status:409});assert.deepEqual(validateDocumentAssignments([],recipients,[]),[]);});

test("document-free staging acceptance cannot send a pack containing visible attachments",()=>{
  const withDocument={...body,sections:[{id,type:"documents",title:"Booking",layout:"classic",visible:true,content:{items:[{id,documentId:id,label:"Hotel confirmation",classification:"standard"}]}}]};
  assert.throws(()=>validatePackDelivery(plan,{fullyPaid:true},withDocument,Date.parse("2026-12-15T00:00:00Z")),{status:409});
});
