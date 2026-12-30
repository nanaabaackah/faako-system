import test from "node:test";
import assert from "node:assert/strict";
import { proposalDeliveryConfig, proposalPayload, ProposalDelivery, deliverOneProposal, assertProposalLinkAction } from "../src/travel-plans/proposal-delivery.js";
import { isAllowedPortalApiRoute } from "../src/portal/proxy.js";
const fakeCapability={issueLink:()=>"synthetic-capability"};
test("proposal delivery requires explicit activation and valid independent sharing configuration",()=>{
  assert.equal(proposalDeliveryConfig({}),null);
  assert.throws(()=>proposalDeliveryConfig({TWE_PROPOSAL_DELIVERY_ENABLED:"true"}));
});
test("production client receives their own link, staff copy contains no capability, staging is redirected",()=>{
  for(const environment of ["production","staging"]) {
    const config={environment,from:"Travel With Ease <info@example.com>",portalOrigin:"https://portal.travelwitheasegh.com"};
    const share={environment,recipient_email:"traveller@example.com"};
    const client=proposalPayload(config,share,fakeCapability);
    const staff=proposalPayload(config,share,fakeCapability,true);
    assert.deepEqual(client.to,[environment==="production"?"traveller@example.com":"testing@travelwitheasegh.com"]);
    assert.deepEqual(staff.to,[environment==="production"?"notifications@travelwitheasegh.com":"testing@travelwitheasegh.com"]);
    assert.match(client.text,/#access=synthetic-capability/);
    assert.doesNotMatch(staff.text+staff.html,/synthetic-capability/);
  }
});
test("delivery queue rejects unauthorized callers and disabled configuration",async()=>{
  const service=new ProposalDelivery({},"tenant",null);
  await assert.rejects(service.queue("TP-ABCDEF123456",1,{id:"10000000-0000-4000-8000-000000000001",role:"editor",organisationId:"tenant"},"test"),{status:403});
  await assert.rejects(service.queue("TP-ABCDEF123456",1,{role:"owner",organisationId:"tenant"},"test"),{status:403});
  await assert.rejects(service.queue("TP-ABCDEF123456",1,{id:"10000000-0000-4000-8000-000000000002",role:"owner",organisationId:"tenant"},"test"),{status:503});
});
test("worker resumes staff copy independently when customer receipt is already persisted",async()=>{
  const job={id:"job",environment:"staging",recipient_email:"traveller@example.com",client_provider_id:"already-sent"};
  const calls=[];
  const outbox={pool:{query:async()=>({rows:[]})},organisationId:"tenant",config:{environment:"staging",from:"info@example.com",portalOrigin:"https://portal.travelwitheasegh.com"},capabilities:fakeCapability,
    claim:async()=>job,current:async()=>job,recordProvider:async(_job,staff,id)=>calls.push([staff,id]),finish:async()=>calls.push("finished"),fail:async()=>calls.push("failed")};
  const sender={sendMessage:async(payload,key)=>{assert.deepEqual(payload.to,["testing@travelwitheasegh.com"]);assert.match(key,/-proposal-staff-/);return "staff-id";}};
  assert.equal(await deliverOneProposal(outbox,sender),true);
  assert.deepEqual(calls,[[true,"staff-id"],"finished"]);
});
test("portal permits only explicit proposal send action",()=>{
  assert.equal(isAllowedPortalApiRoute("POST","/api/agent/travel-plans/TP-ABCDEF123456/send-proposal"),true);
  assert.equal(isAllowedPortalApiRoute("GET","/api/agent/travel-plans/TP-ABCDEF123456/send-proposal"),false);
});

test("link actions preserve existing verification for resends and reject busy or expired shares",()=>{
  const now=Date.now(), share={delivery_status:"sent",expires_at:new Date(now+60000),revoked_at:null};
  assert.doesNotThrow(()=>assertProposalLinkAction(share,"resend",now));
  assert.throws(()=>assertProposalLinkAction({...share,expires_at:new Date(now)},"resend",now),{status:409});
  assert.throws(()=>assertProposalLinkAction({...share,revoked_at:new Date(now)},"resend",now),{status:409});
  assert.doesNotThrow(()=>assertProposalLinkAction({...share,revoked_at:new Date(now)},"regenerate",now));
  for(const action of ["resend","regenerate","revoke"])assert.throws(()=>assertProposalLinkAction({...share,delivery_status:"processing"},action,now),{status:409});
  assert.doesNotThrow(()=>assertProposalLinkAction({...share,delivery_status:"pending"},"revoke",now));
});
test("link management is an explicit mutation route",()=>{
  assert.equal(isAllowedPortalApiRoute("POST","/api/agent/travel-plans/TP-ABCDEF123456/proposal-link"),true);
  assert.equal(isAllowedPortalApiRoute("GET","/api/agent/travel-plans/TP-ABCDEF123456/proposal-link"),false);
});
test("resend uses a new message-based provider idempotency key",async()=>{
  const job={id:"share",environment:"staging",recipient_email:"traveller@example.com",client_message_id:"new-client",staff_message_id:"new-staff",client_resend_of:"old-client",staff_resend_of:"old-staff"};
  const keys=[];
  const outbox={pool:{query:async()=>({rows:[]})},organisationId:"tenant",config:{environment:"staging",from:"info@example.com",portalOrigin:"https://portal.travelwitheasegh.com"},capabilities:fakeCapability,claim:async()=>job,current:async()=>job,recordProvider:async()=>{},finish:async()=>{},fail:async()=>{throw Error("unexpected failure");}};
  await deliverOneProposal(outbox,{sendMessage:async(_payload,key)=>{keys.push(key);return "provider-id";}});
  assert.deepEqual(keys,["twe-staging-proposal-client-new-client","twe-staging-proposal-staff-new-staff"]);
});
