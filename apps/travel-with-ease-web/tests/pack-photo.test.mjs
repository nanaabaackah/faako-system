import test from "node:test";
import assert from "node:assert/strict";
import {fetchPackPhoto} from "../src/lib/proposal-client.js";
test("pack photos use private credentialed requests, not public asset URLs",async()=>{
  const blob=await fetchPackPhoto("https://example.com/","private-link","photo-1",undefined,async(url,options)=>{
    assert.equal(url,"https://example.com/api/public/travel-packs/image");
    assert.equal(options.method,"POST");
    assert.equal(options.credentials,"include");
    assert.equal(options.cache,"no-store");
    assert.equal(options.referrerPolicy,"no-referrer");
    assert.deepEqual(JSON.parse(options.body),{link:"private-link",imageRef:"photo-1"});
    return new Response("test",{headers:{"content-type":"image/webp"}});
  });
  assert.equal(blob.size,4);
  await assert.rejects(fetchPackPhoto("","private-link","photo-1",undefined,async()=>new Response("test",{headers:{"content-type":"text/html"}})),/format/);
  await assert.rejects(fetchPackPhoto("","private-link","photo-1",undefined,async()=>new Response("",{status:401})),{status:401});
});
