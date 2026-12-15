import test from "node:test";
import assert from "node:assert/strict";
import { createProposalCapabilities, readProposalLinkConfig } from "../src/travel-plans/proposal-capabilities.js";
import { validateProposalDecision } from "../src/travel-plans/proposal-decisions.js";
const id = n => "10000000-0000-4000-8000-" + String(n).padStart(12,"0");
const now = Date.parse("2026-12-15T10:00:00Z");
const share = {id:id(1),organisation_id:id(2),plan_id:id(3),revision_id:id(4),participant_id:id(5),environment:"staging",generation:1,recipient_email:"one@example.com",created_at:new Date(now),expires_at:new Date(now+7*86400000),revoked_at:null};
const config = {environment:"staging",key:Buffer.alloc(32,7)};
test("capabilities are revision, tenant, participant, generation and environment bound",()=>{
  const service=createProposalCapabilities(config,()=>now);
  const link=service.issueLink(share);
  assert.equal(service.shareId(link),share.id);
  assert.equal(service.verifyLink(share,link),true);
  for(const patch of [{revision_id:id(6)},{participant_id:id(6)},{organisation_id:id(6)},{generation:2},{recipient_email:"other@example.com"},{environment:"production"},{revoked_at:new Date(now)}]) assert.equal(service.verifyLink({...share,...patch},link),false);
  assert.equal(service.verifyLink(share,link.slice(0,-1)+(link.endsWith("A")?"B":"A")),false);
  assert.equal(createProposalCapabilities(config,()=>now+7*86400000).verifyLink(share,link),false);
});
test("recipient proof and link cannot substitute for each other",()=>{
  const service=createProposalCapabilities(config,()=>now);
  const link=service.issueLink(share), proof=service.issueVerifiedRecipient(share);
  assert.equal(service.verifyRecipient(share,link),false);
  assert.equal(service.verifyLink(share,proof),false);
  assert.equal(service.verifyRecipient(share,proof),true);
  assert.equal(createProposalCapabilities(config,()=>now+15*60000).verifyRecipient(share,proof),true);
  assert.equal(createProposalCapabilities(config,()=>now+6*86400000).verifyRecipient(share,proof),true);
  assert.equal(createProposalCapabilities(config,()=>now+7*86400000).verifyRecipient(share,proof),false);
  assert.equal(service.verifyRecipient({...share,revoked_at:new Date(now)},proof),false);
  assert.equal(service.verifyRecipient({...share,generation:2},proof),false);
});
test("proposal sharing is opt-in and requires its own secret",()=>{
  assert.equal(readProposalLinkConfig({}),null);
  assert.throws(()=>readProposalLinkConfig({TWE_PROPOSAL_SHARING_ENABLED:"true"}));
  const secret=Buffer.alloc(32,7).toString("base64url");
  assert.throws(()=>readProposalLinkConfig({TWE_PROPOSAL_SHARING_ENABLED:"true",TWE_PROPOSAL_SHARING_SECRET:secret,TWE_INVITATION_DELIVERY_SECRET:secret}));
  assert.equal(readProposalLinkConfig({APP_ENV:"staging",TWE_PROPOSAL_SHARING_ENABLED:"true",TWE_PROPOSAL_SHARING_SECRET:secret}).environment,"staging");
});
test("decisions require current terms and a visible approved pricing option",()=>{
  const body={sections:[{visible:true,type:"budget",content:{options:[{id:id(1)}]}},{visible:false,type:"budget",content:{options:[{id:id(2)}]}}]};
  const accepted={decision:"accepted",selectedOptionId:id(1),termsVersion:"test-v1"};
  assert.equal(validateProposalDecision(accepted,body,"test-v1").decision,"accepted");
  assert.throws(()=>validateProposalDecision({...accepted,selectedOptionId:id(2)},body,"test-v1"),{status:409});
  assert.throws(()=>validateProposalDecision(accepted,body,"test-v2"),{status:409});
  assert.throws(()=>validateProposalDecision({...accepted,decision:"declined"},body,"test-v1"));
});
