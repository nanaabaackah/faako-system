import test from "node:test";
import assert from "node:assert/strict";
import {fetchPackDocument} from "../src/lib/proposal-client.js";
const entry={id:"test-entry",label:"Hotel confirmation",mimeType:"application/pdf",byteSize:4};
test("downloads are credentialed POSTs and validate file type and size",async()=>{
  const fake=async(url,options)=>{
    assert.equal(url,"https://example.com/api/public/travel-packs/document");
    assert.equal(options.credentials,"include");
    assert.equal(options.cache,"no-store");
    assert.equal(options.referrerPolicy,"no-referrer");
    assert.deepEqual(JSON.parse(options.body),{link:"private-link",entryId:entry.id});
    return new Response("test",{headers:{"content-type":"application/pdf"}});
  };
  const file=await fetchPackDocument("https://example.com","private-link",entry,undefined,fake);
  assert.equal(file.fileName,"Hotel confirmation.pdf");
  assert.equal(file.blob.size,4);
  await assert.rejects(fetchPackDocument("","private-link",entry,undefined,async()=>new Response("test",{headers:{"content-type":"text/html"}})),/format/);
  await assert.rejects(fetchPackDocument("","private-link",entry,undefined,async()=>new Response("too long",{headers:{"content-type":"application/pdf"}})),/size/);
  await assert.rejects(fetchPackDocument("","private-link",entry,undefined,async()=>new Response("",{status:401})),{status:401});
});
