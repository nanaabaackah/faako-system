import test from "node:test";
import assert from "node:assert/strict";
import { packPayload,canDispatchPack,deliverOnePack,readPackDeliveryConfig } from "../src/travel-plans/pack-outbox.js";
const share={revision_id:"approved",recipient_email:"traveller@example.com",environment:"staging",expires_at:"2027-01-28T00:00:00Z"};
const plan={stage:"pack",status:"approved",approved_revision_id:"approved"};
const now=Date.parse("2026-12-16T00:00:00Z");
test("dispatch checks payment, approval, revision, expiry and revocation",()=>{
  assert.equal(canDispatchPack(plan,{fullyPaid:true},share,now),true);
  assert.equal(canDispatchPack({...plan,status:"delivered"},{fullyPaid:true},share,now),true);
  assert.equal(canDispatchPack(plan,{fullyPaid:false},share,now),false);
  assert.equal(canDispatchPack({...plan,status:"draft"},{fullyPaid:true},share,now),false);
  assert.equal(canDispatchPack({...plan,approved_revision_id:"other"},{fullyPaid:true},share,now),false);
  assert.equal(canDispatchPack(plan,{fullyPaid:true},{...share,revoked_at:new Date(now)},now),false);
  assert.equal(canDispatchPack(plan,{fullyPaid:true},share,Date.parse(share.expires_at)),false);
});
test("staging routes to test mailbox, staff copy contains no private link",()=>{
  for(const environment of ["staging","production"]){
    const config={environment,from:"info@example.com",portalOrigin:"https://portal.travelwitheasegh.com"};
    const caps={issueLink:()=>"synthetic-pack-capability"};
    const client=packPayload(config,{...share,environment},caps),staff=packPayload(config,{...share,environment},caps,true);
    assert.deepEqual(client.to,[environment==="production"?share.recipient_email:"testing@travelwitheasegh.com"]);
    assert.deepEqual(staff.to,[environment==="production"?"notifications@travelwitheasegh.com":"testing@travelwitheasegh.com"]);
    assert.match(client.text,/27 January 2027|January 27, 2027/);
    assert.match(client.text,/travel-pack#access=synthetic-pack-capability/);
    assert.doesNotMatch(staff.text+staff.html,/synthetic-pack-capability/);
  }
});
test("worker sends client first and stops on blocked payment",async()=>{
  const calls=[],job={id:"share"};
  const outbox={claim:async()=>job,dispatch:async(_j,_s,staff)=>calls.push(staff),finish:async()=>calls.push("finished"),fail:async(_j,blocked)=>calls.push(blocked)};
  await deliverOnePack(outbox,{});
  assert.deepEqual(calls,[false,true,"finished"]);
  calls.length=0;
  outbox.dispatch=async()=>{throw new Error("pack_delivery_blocked");};
  await deliverOnePack(outbox,{});
  assert.deepEqual(calls,[true]);
  assert.equal(readPackDeliveryConfig({TWE_PACK_DELIVERY_ENABLED:"true",TWE_PACK_CLIENT_ENABLED:"true"}),null);
});

const packEnv={TWE_PACK_DELIVERY_ENABLED:"true",TWE_PACK_CLIENT_ENABLED:"true",TWE_PROPOSAL_SHARING_ENABLED:"true",TWE_PROPOSAL_SHARING_SECRET:Buffer.alloc(32,7).toString("base64url"),TWE_RESEND_API_KEY:"synthetic",TWE_EMAIL_FROM:"testing@example.invalid",TWE_PORTAL_ORIGIN:"https://cms.example.invalid"};
test("staging acceptance is explicit and validates configuration",()=>{
  const env={...packEnv,APP_ENV:"staging",TWE_PACK_STAGING_ACCEPTANCE_ENABLED:"true"};
  assert.equal(readPackDeliveryConfig(env).environment,"staging");
  for(const name of ["TWE_PACK_STAGING_ACCEPTANCE_ENABLED","TWE_PACK_DELIVERY_ENABLED","TWE_PACK_CLIENT_ENABLED"])assert.equal(readPackDeliveryConfig({...env,[name]:"false"}),null);
  assert.equal(readPackDeliveryConfig({...env,APP_ENV:"test"}),null);
  assert.equal(readPackDeliveryConfig({...env,APP_ENV:"development"}),null);
  assert.throws(()=>readPackDeliveryConfig({...env,TWE_RESEND_API_KEY:""}));
  assert.throws(()=>readPackDeliveryConfig({...env,TWE_PROPOSAL_SHARING_ENABLED:"false"}));
});
test("production delivers with its own two switches and complete configuration",()=>{
  const env={...packEnv,APP_ENV:"production"};
  assert.equal(readPackDeliveryConfig(env).environment,"production");
  assert.equal(readPackDeliveryConfig({...env,TWE_PACK_STAGING_ACCEPTANCE_ENABLED:"false"}).environment,"production");
  for(const name of ["TWE_PACK_DELIVERY_ENABLED","TWE_PACK_CLIENT_ENABLED"])assert.equal(readPackDeliveryConfig({...env,[name]:"false"}),null);
  assert.equal(readPackDeliveryConfig({...env,TWE_PACK_DELIVERY_ENABLED:undefined}),null);
  assert.throws(()=>readPackDeliveryConfig({...env,TWE_RESEND_API_KEY:""}),/configuration is incomplete/);
  assert.throws(()=>readPackDeliveryConfig({...env,TWE_EMAIL_FROM:""}),/configuration is incomplete/);
  assert.throws(()=>readPackDeliveryConfig({...env,TWE_PROPOSAL_SHARING_ENABLED:"false"}),/configuration is incomplete/);
  assert.throws(()=>readPackDeliveryConfig({...env,TWE_PROPOSAL_SHARING_SECRET:""}));
});
