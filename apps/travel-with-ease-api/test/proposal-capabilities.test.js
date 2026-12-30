import { createHmac } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { createProposalCapabilities, readProposalLinkConfig } from "../src/travel-plans/proposal-capabilities.js";
import { validateProposalDecision } from "../src/travel-plans/proposal-decisions.js";
const id = n => "10000000-0000-4000-8000-" + String(n).padStart(12,"0");
const now = Date.parse("2026-12-15T10:00:00Z");
const share = {id:id(1),organisation_id:id(2),plan_id:id(3),revision_id:id(4),participant_id:id(5),environment:"staging",generation:1,recipient_email:"one@example.com",created_at:new Date(now),expires_at:new Date(now+7*86400000),revoked_at:null};
const config = {environment:"staging",key:Buffer.alloc(32,7)};
// Mirrors the pre-v2 issuer so links already in clients' inboxes stay covered.
function legacyToken(share,purpose,key=config.key) {
  const expires=Math.floor(new Date(share.expires_at).getTime()/1000);
  const mac=createHmac("sha256",key).update(JSON.stringify(["twe-proposal-v1",purpose,share.environment,share.organisation_id,share.plan_id,share.revision_id,share.participant_id,share.id,share.generation,share.recipient_email,expires])).digest("base64url");
  return ["v1",share.id,expires,mac].join(".");
}
test("v2 links are tenant, generation, recipient and environment bound but survive amendments",()=>{
  const service=createProposalCapabilities(config,()=>now);
  const link=service.issueLink(share);
  assert.match(link,/^v2\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
  assert.equal(service.shareId(link),share.id);
  assert.equal(service.verifyLink(share,link),true);
  const amended={...share,revision_id:id(6),participant_id:id(7),refreshed_at:new Date(now+9*86400000),expires_at:new Date(now+16*86400000)};
  assert.equal(createProposalCapabilities(config,()=>now+10*86400000).verifyLink(amended,link),true);
  for(const patch of [{organisation_id:id(6)},{plan_id:id(6)},{generation:2},{recipient_email:"other@example.com"},{environment:"production"},{revoked_at:new Date(now)}]) assert.equal(service.verifyLink({...share,...patch},link),false);
  assert.equal(service.verifyLink({...share,id:id(9)},link),false);
  assert.equal(service.verifyLink(share,link.slice(0,-1)+(link.endsWith("A")?"B":"A")),false);
  assert.equal(createProposalCapabilities(config,()=>now+7*86400000).verifyLink(share,link),false);
  assert.equal(createProposalCapabilities({...config,key:Buffer.alloc(32,8)},()=>now).verifyLink(share,link),false);
});
test("legacy v1 links still verify until the share is amended",()=>{
  const service=createProposalCapabilities(config,()=>now);
  const link=legacyToken(share,"link"),proof=legacyToken(share,"verified-recipient");
  assert.equal(service.shareId(link),share.id);
  assert.equal(service.verifyLink(share,link),true);
  assert.equal(service.verifyRecipient(share,proof),true);
  assert.equal(service.verifyRecipient(share,link),false);
  for(const patch of [{revision_id:id(6)},{participant_id:id(6)},{generation:2},{revoked_at:new Date(now)}]) assert.equal(service.verifyLink({...share,...patch},link),false);
});
test("a legacy link opens an updated share only when it was signed for an earlier revision of it",()=>{
  const link=legacyToken(share,"link"),later=now+9*86400000,service=createProposalCapabilities(config,()=>later);
  const updated={...share,revision_id:id(8),participant_id:id(9),refreshed_at:new Date(later),expires_at:new Date(later+7*86400000)};
  const earlier=[{revision_id:id(8),participant_id:id(9)},{revision_id:id(6),participant_id:id(7)},{revision_id:share.revision_id,participant_id:share.participant_id}];
  assert.equal(service.verifyLink(updated,link),false);
  assert.equal(service.verifyEarlierLink(updated,link,earlier),true);
  assert.equal(service.verifyEarlierLink(updated,link,earlier.slice(0,2)),false);
  assert.equal(service.verifyEarlierLink(updated,link.slice(0,-2)+(link.endsWith("AA")?"BB":"AA"),earlier),false);
  assert.equal(service.verifyEarlierLink(updated,legacyToken(share,"link",Buffer.alloc(32,8)),earlier),false);
  assert.equal(service.verifyEarlierLink(updated,legacyToken(share,"verified-recipient"),earlier),false,"a session proof is never a link");
  for(const patch of [{generation:2},{recipient_email:"other@example.com"},{revoked_at:new Date(later)},{expires_at:new Date(later-1000)},{environment:"production"},{id:id(9)}])assert.equal(service.verifyEarlierLink({...updated,...patch},link,earlier),false);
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
  assert.equal(service.verifyRecipient({...share,revision_id:id(6),participant_id:id(7)},proof),true);
  assert.equal(Number(proof.split(".")[2]),Math.floor(share.expires_at.getTime()/1000));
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
