import test from "node:test";
import assert from "node:assert/strict";
import { participantRosterSchema, summarizeParticipants, assertGroupAccepted, ProposalParticipants } from "../src/travel-plans/participants.js";
import { isAllowedPortalApiRoute } from "../src/portal/proxy.js";
const roster={expectedVersion:1,participants:[{name:"One",email:"ONE@example.com"},{name:"Two",email:"two@example.com"}]};
test("rosters normalize addresses and require two distinct participants",()=>{
  assert.equal(participantRosterSchema.parse(roster).participants[0].email,"one@example.com");
  assert.equal(participantRosterSchema.safeParse({...roster,participants:[roster.participants[0]]}).success,false);
  assert.equal(participantRosterSchema.safeParse({...roster,participants:[roster.participants[0],{name:"Other",email:"one@example.com"}]}).success,false);
});
test("conversion requires every group participant to accept",()=>{
  for(const rows of [[],[{decision:"accepted"}],[{decision:"accepted"},{decision:null}],[{decision:"accepted"},{decision:"declined"}],[{decision:"accepted"},{decision:"changes_requested"}]]) assert.throws(()=>assertGroupAccepted(summarizeParticipants(rows)),{status:409});
  assert.doesNotThrow(()=>assertGroupAccepted(summarizeParticipants([{decision:"accepted"},{decision:"accepted"}])));
});
test("roster lock requires an authorized tenant approver",async()=>{
  const service=new ProposalParticipants({},"tenant");
  for(const actor of [{role:"editor",organisationId:"tenant"},{role:"owner",organisationId:"other"}]) await assert.rejects(service.lockRoster("TP-ABCDEF123456",roster,actor,"test"),{status:403});
});
test("only explicit participant routes are allowed",()=>{
  for(const method of ["GET","POST"]) assert.equal(isAllowedPortalApiRoute(method,"/api/agent/travel-plans/TP-ABCDEF123456/participants"),true);
  assert.equal(isAllowedPortalApiRoute("DELETE","/api/agent/travel-plans/TP-ABCDEF123456/participants"),false);
});


test("participant summaries retain submitted comments",()=>{
 const summary=summarizeParticipants([{decision:"declined",comment:"Different dates please"},{decision:"changes_requested",comment:"Please change hotel"}]);
 assert.equal(summary.items[0].comment,"Different dates please");
 assert.equal(summary.declined,1);
 assert.equal(summary.changesRequested,1);
 assert.equal(summary.allAccepted,false);
});
