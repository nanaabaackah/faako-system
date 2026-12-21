import test from "node:test";
import assert from "node:assert/strict";
import { reviewNotificationPayload, deliverOneReviewNotification, enqueueReviewNotification } from "../src/notifications/review-notifications.js";
import { ResendSender } from "../src/notifications/resend.js";

const id="10000000-0000-4000-8000-000000000001";
const recipient="editor@example.invalid";
const config=environment=>({environment,from:"Travel With Ease <hello@example.invalid>",portalOrigin:environment==="production"?"https://portal.example.invalid":"https://staging-portal.example.invalid",apiKey:"synthetic"});
const job=environment=>({id,record_id:id,record_type:"travel_plan",event_type:"review_requested",recipient_id:id,environment});

test("review alerts go to the verified staff address in production and only the test mailbox otherwise",()=>{
  for(const environment of ["development","test","staging","production"]){
    const payload=reviewNotificationPayload(config(environment),job(environment),recipient);
    assert.deepEqual(payload.to,[environment==="production"?recipient:"testing@travelwitheasegh.com"]);
    assert.equal(Object.hasOwn(payload,"cc"),false);
    assert.equal(Object.hasOwn(payload,"bcc"),false);
    assert.equal(payload.subject.startsWith("[STAGING]"),environment!=="production");
    assert.ok(payload.text.includes(config(environment).portalOrigin+"/?section=plans"));
  }
  assert.throws(()=>reviewNotificationPayload(config("production"),job("production"),null),/recipient_unverified/);
  assert.throws(()=>reviewNotificationPayload(config("staging"),job("production"),recipient),/delivery_configuration_changed/);
});

test("review notifications use tenant-scoped active role resolution and explicit decision recipient",async()=>{
  const calls=[];
  const client={query:async(sql,values)=>{calls.push({sql,values});}};
  await enqueueReviewNotification(client,{organisationId:id,recordType:"enquiry",recordId:id,eventType:"approved",recipientId:id});
  assert.deepEqual(calls[0].values,[id,"enquiry",id,"approved",id]);
  assert.match(calls[0].sql,/u\.organisation_id=\$1 AND u\.active/);
  assert.match(calls[0].sql,/u\.role IN \('owner','platform_admin'\)/);
  assert.match(calls[0].sql,/u\.id=\$5 AND u\.role='editor'/);
});

test("worker rechecks recipient identity, blocks changed targets and uses a stable delivery key",async()=>{
  const sent=[],finished=[],failed=[];
  const cfg=config("staging");
  const queued={...job("staging"),delivery_payload:reviewNotificationPayload(cfg,job("staging"),recipient)};
  const outbox={config:cfg,pool:{},claim:async()=>queued,recipient:async()=>({email:recipient}),finish:async(j,p)=>{finished.push([j.id,p]);return true;},fail:async j=>failed.push(j.id)};
  const sender=new ResendSender(cfg,async(_url,options)=>{
    sent.push({payload:JSON.parse(options.body),key:options.headers["Idempotency-Key"]});
    return {ok:true,json:async()=>({id:"provider-review"})};
  });
  assert.equal(await deliverOneReviewNotification(outbox,sender),true);
  assert.deepEqual(sent[0].payload.to,["testing@travelwitheasegh.com"]);
  assert.equal(sent[0].key,"twe-staging-review-"+id);
  assert.deepEqual(finished,[[id,"provider-review"]]);
  queued.delivery_payload.to=[recipient];
  await deliverOneReviewNotification(outbox,sender);
  assert.equal(sent.length,1);
  assert.deepEqual(failed,[id]);
  outbox.recipient=async()=>undefined;
  await deliverOneReviewNotification(outbox,sender);
  assert.equal(sent.length,1);
  assert.deepEqual(failed,[id,id]);
});

test("client responses tell staff what happened without repeating client details",()=>{
  for(const [decision,subject,words] of [["accepted","Proposal accepted","A client accepted proposal"],["declined","Proposal declined","A client declined proposal"],["changes_requested","Changes requested","A client asked for changes to proposal"]]){
    const payload=reviewNotificationPayload(config("production"),{...job("production"),event_type:"client_"+decision},"owner@example.invalid");
    assert.equal(payload.subject,"Travel With Ease — "+subject);
    assert.ok(payload.text.includes(words+" TP-100000000000. Open it to read their response."));
    assert.ok(payload.text.includes("/?section=plans&plan=TP-100000000000"));
    assert.deepEqual(payload.to,["owner@example.invalid"]);
    assert.deepEqual(reviewNotificationPayload(config("staging"),{...job("staging"),event_type:"client_"+decision},"owner@example.invalid").to,["testing@travelwitheasegh.com"]);
  }
});
