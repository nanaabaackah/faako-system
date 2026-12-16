import test from "node:test";
import assert from "node:assert/strict";
import {projectTravelPack,TravelPackClient} from "../src/travel-plans/pack-client.js";
import {packSessionCookieName} from "../src/travel-plans/pack-public-routes.js";
import {RecipientVerification,codeMac,matchesCode} from "../src/travel-plans/recipient-verification.js";
const id="10000000-0000-4000-8000-000000000001";
const body={schemaVersion:1,trip:{title:"Trip",destination:"Accra",startDate:"2027-01-01",endDate:"2027-01-10",currency:"GHS"},cover:{layout:"classic",headline:"Trip"},sections:[],closing:{heading:"Enjoy",message:"Safe travels"}};
test("pack shares use separate remembered cookies and verification tables",()=>{
  const token="p1."+id+".1800000000."+"a".repeat(43);
  assert.equal(packSessionCookieName(token),"twe_pack_"+id);
  assert.equal(packSessionCookieName(token.replace("p1.","v1.")),null);
  assert.equal(new RecipientVerification(null,id,"test",null,null,null,"pack").verificationTable,"twe.travel_pack_verifications");
  assert.equal(new RecipientVerification(null,id,"test",null,null,null,"proposal").verificationTable,"twe.proposal_verifications");
  const key=Buffer.alloc(32,7);
  assert.equal(matchesCode(key,id,id,"001234",codeMac(key,id,id,"001234")),true);
});
test("private documents fail closed and missing proof cannot view a pack",async()=>{
  assert.equal(projectTravelPack(body).trip.title,"Trip");
  assert.throws(()=>projectTravelPack({...body,sections:[{id,type:"documents",title:"Documents",layout:"classic",visible:true,content:{items:[{id,documentId:id,label:"Passport",classification:"sensitive"}]}}]}),{status:404});
  const client=new TravelPackClient(null,id,"test",null,null,null);
  await assert.rejects(client.view("link",null),{status:401});
});
