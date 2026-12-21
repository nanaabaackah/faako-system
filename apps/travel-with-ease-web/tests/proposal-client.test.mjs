import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { proposalLinkFromHash,normalizeVerificationCode,proposalRequest } from "../src/lib/proposal-client.js";
const link="v1.10000000-0000-4000-8000-000000000001.1800000000."+"a".repeat(43);
test("private access reads fragment and preserves leading zeroes",()=>{
  assert.equal(proposalLinkFromHash("#access="+link),link);
  const stable="v2.10000000-0000-4000-8000-000000000001."+"a".repeat(43);
  assert.equal(proposalLinkFromHash("#access="+stable),stable);
  // A verified-recipient proof shape is never accepted as a link.
  assert.equal(proposalLinkFromHash("#access=v2.10000000-0000-4000-8000-000000000001.1800000000."+"a".repeat(43)),"");
  for(const hash of ["","?access="+link,"access="+link,"#access=bad","#other="+link,"#access="+link+"&access="+link]) assert.equal(proposalLinkFromHash(hash),"");
  assert.equal(normalizeVerificationCode("00 1234"),"001234");
  assert.equal(normalizeVerificationCode("ab1234567"),"123456");
});
test("requests send private link in POST body and use remembered cookie",async()=>{
  const fake=async(url,options)=>{
    assert.equal(url,"https://api.example.com/api/public/proposals/view");
    assert.equal(options.credentials,"include");
    assert.equal(options.cache,"no-store");
    assert.equal(options.referrerPolicy,"no-referrer");
    assert.deepEqual(JSON.parse(options.body),{link});
    return {ok:true,json:async()=>({data:{opened:true}})};
  };
  assert.deepEqual(await proposalRequest("https://api.example.com","view",{link},undefined,fake),{opened:true});
  await assert.rejects(proposalRequest("","view",{link},undefined,async()=>({ok:false,status:401,json:async()=>null})),{status:401});
});
test("private proposal is isolated from marketing analytics and uses shared controls",()=>{
  const source=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
  const page=source("src/pages/proposal.astro"),client=source("src/components/ProposalClient.jsx");
  assert.match(page,/noindex, nofollow, noarchive/);
  assert.match(page,/<ProposalClient client:load/);
  assert.doesNotMatch(page,/BaseLayout|AnalyticsConsent|SiteSearch/);
  assert.match(client,/autoComplete="one-time-code"/);
  assert.match(client,/inputMode="numeric"/);
  assert.doesNotMatch(client,/localStorage\.|sessionStorage\.|dangerouslySetInnerHTML/);
  assert.match(source("public/_headers"),/\/proposal\n\s+X-Robots-Tag: noindex/);
});
test("client documents apply the approved cover and section layout contract",()=>{
  const source=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
  const client=source("src/components/ProposalClient.jsx");
  const pkg=path=>readFileSync(new URL("../../../packages/ui/src/"+path,import.meta.url),"utf8");
  const shared=pkg("components/TWETravelDocument.tsx"),view=pkg("travel-document/TravelDocumentView.tsx"),styles=pkg("travel-document/travel-document.css");
  // The client and the staff preview render through the same shared view.
  assert.match(client,/<TravelDocumentView kind=\{mode\}/);
  assert.match(source("src/pages/proposal.astro"),/import "@faako\/ui\/travel-document\.css"/);
  assert.match(view,/<TWETravelDocument as="div"/);
  assert.match(view,/<TWETravelDocumentSection id=/);
  assert.match(client,/Send change request/);
  assert.match(client,/accept this proposal/);
  assert.match(shared,/data-document-layout=\{layout\}/);
  assert.match(shared,/data-layout=\{layout\}/);
  for(const layout of ["classic","editorial","immersive"]) assert.match(styles,new RegExp(`data-layout=\\"${layout}\\"`));
  assert.match(styles,/@media\(prefers-reduced-motion:reduce\)/);
});
