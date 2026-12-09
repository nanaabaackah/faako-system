import test from "node:test";
import assert from "node:assert/strict";
import { compareContent } from "../src/content/change-comparison.js";

const imageA = "d6e28ab4-4e01-4c27-8f90-b222ed03d264";
const imageB = "aab42d8e-29c3-4f42-b0b2-8c93ac3da660";

test("comparison ignores internal record identity and object-key ordering", () => {
  assert.deepEqual(compareContent("home", { id:imageA, entries:[{id:imageA,heading:"Welcome",text:"Original"}] }, { id:imageB, entries:[{text:"Original",heading:"Welcome",id:imageA}] }), []);
  assert.deepEqual(compareContent("home",{heading:"Welcome",body:"Intro"},{body:"Intro",heading:"Welcome"}),[]);
});

test("editorial changes use established section and field labels", () => {
  assert.deepEqual(compareContent("home",{editorialCopy:{heroSignature:"Before"}},{editorialCopy:{heroSignature:"After"}}),[
    {section:"Hero",field:"handwritten phrase",type:"modified",before:"Before",after:"After"}
  ]);
});

test("media changes carry thumbnail references rather than raw image ID text", () => {
  const changes = compareContent("home",{imageId:imageA},{imageId:imageB});
  assert.equal(changes.length,1);
  assert.deepEqual(changes[0].before,{mediaId:imageA});
  assert.deepEqual(changes[0].after,{mediaId:imageB});
  assert.equal(changes[0].field,"Image");
  const gallery = compareContent("packages",{galleryImageIds:[imageA]},{galleryImageIds:[imageB,imageA]});
  assert.deepEqual(gallery[0].before,[{mediaId:imageA}]);
  assert.deepEqual(gallery[0].after,[{mediaId:imageB},{mediaId:imageA}]);
});

test("package price and collection ordering remain understandable", () => {
  const first={slug:"nairobi",title:"Nairobi",tiers:[{id:"standard",label:"Standard",amountMinor:1950000}]};
  const second={slug:"bali",title:"Bali"};
  const updated={...first,tiers:[{...first.tiers[0],amountMinor:2100000}]};
  const changes=compareContent("packages",{packages:[first,second]},{packages:[second,updated]});
  assert.equal(changes.length,2);
  assert.equal(changes[0].field,"Price");
  assert.match(changes[0].before,/19,500/);
  assert.match(changes[0].after,/21,000/);
  assert.equal(changes[1].field,"Order");
});

test("added and removed text is distinguished from modifications", () => {
  const changes=compareContent("home",{heading:"Old",body:"Removed"},{heading:"New",ctaLabel:"Plan a trip"});
  assert.deepEqual(changes.map(change=>change.type),["modified","removed","added"]);
});
