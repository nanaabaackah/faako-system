import { createHmac } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { createPackCapabilities } from "../src/travel-plans/pack-capabilities.js";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const now=Date.parse("2026-12-16T00:00:00Z");
const share={id:id(1),organisation_id:id(2),plan_id:id(3),revision_id:id(4),recipient_email:"traveller@example.com",generation:1,environment:"staging",trip_end_date:"2027-01-20",created_at:new Date(now),expires_at:new Date("2027-01-28T00:00:00.000Z"),revoked_at:null};
const settings={environment:"staging",key:Buffer.alloc(32,7)};
test("pack link and verified proof remain valid throughout trip and seven days after",()=>{
  const c=createPackCapabilities(settings,()=>now),link=c.issueLink(share),proof=c.issueVerifiedRecipient(share);
  assert.equal(c.shareId(link),share.id);
  assert.equal(c.verifyRecipient(share,link),false);
  assert.equal(c.verifyLink(share,proof),false);
  const late=createPackCapabilities(settings,()=>Date.parse("2027-01-27T23:59:59Z"));
  assert.equal(late.verifyLink(share,link),true);
  assert.equal(late.verifyRecipient(share,proof),true);
  const expired=createPackCapabilities(settings,()=>share.expires_at.getTime());
  assert.equal(expired.verifyLink(share,link),false);
  assert.equal(expired.verifyRecipient(share,proof),false);
  for(const patch of [{revoked_at:new Date(now)},{generation:2},{recipient_email:"other@example.com"},{trip_end_date:"2027-01-21"},{environment:"production"},{organisation_id:id(6)}])assert.equal(c.verifyLink({...share,...patch},link),false);
});
test("p2 links survive an amendment that moves the share to a new revision and trip end",()=>{
  const c=createPackCapabilities(settings,()=>now),link=c.issueLink(share),proof=c.issueVerifiedRecipient(share);
  assert.match(link,/^p2\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
  const amended={...share,revision_id:id(5),trip_end_date:"2027-01-25",expires_at:new Date("2027-02-02T00:00:00.000Z")};
  const later=createPackCapabilities(settings,()=>Date.parse("2027-01-30T00:00:00Z"));
  assert.equal(later.verifyLink(amended,link),true);
  assert.equal(c.verifyRecipient(amended,proof),true);
  assert.equal(later.verifyRecipient(amended,proof),false,"a proof ends at the expiry it was issued with");
  assert.equal(c.verifyLink({...amended,id:id(9)},link),false);
});
test("legacy p1 links still verify until the share is amended",()=>{
  const c=createPackCapabilities(settings,()=>now),expires=Math.floor(share.expires_at.getTime()/1000);
  const legacy=purpose=>["p1",share.id,expires,createHmac("sha256",settings.key).update(JSON.stringify(["twe-pack-v1",purpose,share.environment,share.organisation_id,share.plan_id,share.revision_id,share.id,share.generation,share.recipient_email,share.trip_end_date,expires])).digest("base64url")].join(".");
  assert.equal(c.shareId(legacy("link")),share.id);
  assert.equal(c.verifyLink(share,legacy("link")),true);
  assert.equal(c.verifyRecipient(share,legacy("verified-recipient")),true);
  assert.equal(c.verifyLink({...share,revision_id:id(5)},legacy("link")),false);
});
