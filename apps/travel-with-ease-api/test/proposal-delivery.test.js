import test from "node:test";
import assert from "node:assert/strict";
import { proposalDeliveryConfig, proposalPayload, ProposalDelivery, deliverOneProposal } from "../src/travel-plans/proposal-delivery.js";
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
  await assert.rejects(service.queue("TP-ABCDEF123456",1,{role:"editor",organisationId:"tenant"},"test"),{status:403});
  await assert.rejects(service.queue("TP-ABCDEF123456",1,{role:"owner",organisationId:"tenant"},"test"),{status:503});
});
test("worker resumes staff copy independently when customer receipt is already persisted",async()=>{
  const job={id:"job",environment:"staging",recipient_email:"traveller@example.com",client_provider_id:"already-sent"};
  const calls=[];
  const outbox={config:{environment:"staging",from:"info@example.com",portalOrigin:"https://portal.travelwitheasegh.com"},capabilities:fakeCapability,
    claim:async()=>job,current:async()=>job,recordProvider:async(_job,staff,id)=>calls.push([staff,id]),finish:async()=>calls.push("finished"),fail:async()=>calls.push("failed")};
  const sender={sendMessage:async(payload,key)=>{assert.deepEqual(payload.to,["testing@travelwitheasegh.com"]);assert.match(key,/-proposal-staff-/);return "staff-id";}};
  assert.equal(await deliverOneProposal(outbox,sender),true);
  assert.deepEqual(calls,[[true,"staff-id"],"finished"]);
});
test("portal permits only explicit proposal send action",()=>{
  assert.equal(isAllowedPortalApiRoute("POST","/api/agent/travel-plans/TP-ABCDEF123456/send-proposal"),true);
  assert.equal(isAllowedPortalApiRoute("GET","/api/agent/travel-plans/TP-ABCDEF123456/send-proposal"),false);
});
