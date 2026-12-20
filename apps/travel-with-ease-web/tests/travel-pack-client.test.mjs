import test from "node:test";
import assert from "node:assert/strict";
import {proposalLinkFromHash,proposalRequest,packAccessUntil,normalizeVerificationCode} from "../src/lib/proposal-client.js";
const id="10000000-0000-4000-8000-000000000001";
const link="p1."+id+".1800000000."+"a".repeat(43);
test("pack and proposal links cannot be substituted",()=>{
  assert.equal(proposalLinkFromHash("#access="+link,"pack"),link);
  assert.equal(proposalLinkFromHash("#access="+link),"");
  assert.equal(proposalLinkFromHash("#access="+link.replace("p1.","v1."),"pack"),"");
  const stable="p2."+id+"."+"a".repeat(43);
  assert.equal(proposalLinkFromHash("#access="+stable,"pack"),stable);
  assert.equal(proposalLinkFromHash("#access="+stable),"");
  assert.equal(proposalLinkFromHash("#access="+stable.replace("p2.","v2.")),stable.replace("p2.","v2."));
  assert.equal(proposalLinkFromHash("#access="+stable.replace("p2.","v2."),"pack"),"");
  assert.equal(normalizeVerificationCode("001234"),"001234");
});
test("pack client sends cookies, does not cache, and has no decision endpoint",async()=>{
  const requests=[];
  const fake=async(url,options)=>{requests.push([url,options]);return {ok:true,json:async()=>({data:{pack:{}}})};};
  await proposalRequest("https://example.com","view",{link},undefined,fake,"pack");
  assert.equal(requests[0][0],"https://example.com/api/public/travel-packs/view");
  assert.equal(requests[0][1].credentials,"include");
  assert.equal(requests[0][1].cache,"no-store");
  assert.equal(requests[0][1].referrerPolicy,"no-referrer");
  await assert.rejects(proposalRequest("https://example.com","decision",{link},undefined,fake,"pack"));
  assert.equal(requests.length,1);
});
test("access-until displays the last full day rather than midnight expiry",()=>{
  assert.match(packAccessUntil("2027-01-28T00:00:00Z"),/27 January 2027|January 27, 2027/);
  assert.equal(packAccessUntil("bad date"),"");
});
