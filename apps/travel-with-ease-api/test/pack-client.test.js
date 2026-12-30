import test from "node:test";
import assert from "node:assert/strict";
import {buildPackProjection,projectTravelPack,TravelPackClient} from "../src/travel-plans/pack-client.js";
import {projectProposal} from "../src/travel-plans/proposal-client.js";
import {packSessionCookieName} from "../src/travel-plans/pack-public-routes.js";
import {RecipientVerification,codeMac,matchesCode} from "../src/travel-plans/recipient-verification.js";
const id="10000000-0000-4000-8000-000000000001";
const body={schemaVersion:1,trip:{title:"Trip",destination:"Accra",startDate:"2027-01-01",endDate:"2027-01-10",currency:"GHS"},cover:{layout:"classic",headline:"Trip"},sections:[],closing:{heading:"Enjoy",message:"Safe travels"}};
test("pack shares use separate remembered cookies and verification tables",()=>{
  const token="p1."+id+".1800000000."+"a".repeat(43);
  assert.equal(packSessionCookieName(token),"twe_pack_"+id);
  assert.equal(packSessionCookieName(token.replace("p1.","v1.")),null);
  assert.equal(packSessionCookieName("p2."+id+"."+"a".repeat(43)),"twe_pack_"+id);
  assert.equal(packSessionCookieName("v2."+id+"."+"a".repeat(43)),null);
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

const uid=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
function photoBody(){
  return {...structuredClone(body),packDetails:{welcome:"Welcome letter",purpose:"Celebration",practicalInfo:"Bring local currency",insurance:"Review available cover"},cover:{...body.cover,heroMediaId:uid(20)},closing:{...body.closing,mediaId:uid(21)},sections:[
    {id:uid(2),type:"accommodation",title:"Stay",layout:"classic",visible:true,clientNotes:"Check the reception hours",content:{items:[{id:uid(3),name:"Hotel",location:"Accra",checkIn:"2027-01-01",checkOut:"2027-01-02",bookingReference:"PRIVATE-REFERENCE",notes:"INTERNAL-SUPPLIER",clientNotes:"Breakfast included",media:[{mediaId:uid(22),alt:"Hotel",caption:"Your room"}]}]}},
    {id:uid(4),type:"itinerary",title:"Itinerary",layout:"timeline",visible:true,content:{days:[{id:uid(5),day:0,date:"2027-01-01",title:"Arrival",clientNotes:"Day note",experiences:[{id:uid(6),heading:"Walk",time:"9 AM",pickup:"Lobby",estimatedCost:"GHS 25",clientNotes:"Wear shoes"}],media:[{mediaId:uid(20),alt:"Street"}]}]}},
    {id:uid(7),type:"dining",title:"Hidden",layout:"classic",visible:false,content:{items:[{id:uid(8),heading:"Private",media:[{mediaId:uid(23),alt:"Hidden"}]}]}},
    {id:uid(9),type:"packing",title:"Empty",layout:"checklist",visible:true,content:{groups:[]}}
  ]};
}
test("pack projection includes explicitly approved notes and visible image references only",()=>{
  const {pack,photoRefs}=buildPackProjection(photoBody());
  assert.equal(pack.packDetails.welcome,"Welcome letter");
  assert.equal(pack.sections.length,2);
  assert.equal(pack.sections[0].clientNotes,"Check the reception hours");
  assert.equal(pack.sections[0].content.items[0].clientNotes,"Breakfast included");
  assert.equal(pack.sections[0].content.items[0].photos[0].caption,"Your room");
  assert.equal(pack.sections[1].content.days[0].day,0);
  assert.equal(pack.sections[1].content.days[0].experiences[0].pickup,"Lobby");
  assert.equal(pack.sections[1].content.days[0].photos[0].ref,pack.cover.photo.ref);
  assert.equal(photoRefs.get(pack.closing.photo.ref),uid(21));
  assert.equal(photoRefs.get(pack.sections[0].content.items[0].photos[0].ref),uid(22));
  assert.equal([...photoRefs.values()].includes(uid(23)),false);
  const json=JSON.stringify(pack);
  for(const secret of ["PRIVATE-REFERENCE","INTERNAL-SUPPLIER",uid(20),uid(21),uid(22),uid(23)])assert.equal(json.includes(secret),false);
  assert.deepEqual(buildPackProjection(photoBody()).pack,pack);
});
test("photo access requires proof and an image reference in the approved revision",async()=>{
  const revision=photoBody();
  const db={query:async sql=>sql.includes("SELECT body")?{rows:[{body:revision}]}:{rows:[]},release(){}};
  const seen=[];
  const client=new TravelPackClient({connect:async()=>db},id,"test",null,null,null,null,{packPhoto:async mediaId=>{seen.push(mediaId);return Buffer.from("photo");}});
  client.access=async (_db,link,proof)=>{
    assert.equal(link,"approved-link");
    if(proof!=="valid")throw Object.assign(new Error("Invalid proof"),{status:401});
    return {plan:{id:uid(30)},share:{revision_id:uid(31)}};
  };
  await assert.rejects(client.image("approved-link",null,"photo-1"),{status:401});
  await assert.rejects(client.image("approved-link","invalid","photo-1"),{status:401});
  await assert.rejects(client.image("approved-link","valid","photo-99"),{status:404});
  assert.deepEqual(seen,[]);
  assert.deepEqual(await client.image("approved-link","valid","photo-1"),Buffer.from("photo"));
  assert.deepEqual(seen,[uid(20)]);
});

test("proposal clients do not receive pack-only content or photo references",()=>{
  const proposal=projectProposal(photoBody());
  assert.equal(proposal.packDetails,undefined);
  assert.equal(proposal.cover.photo,undefined);
  assert.equal(proposal.sections[0].clientNotes,undefined);
  assert.equal(proposal.sections[0].content.items[0].clientNotes,undefined);
  assert.equal(proposal.sections[0].content.items[0].photos,undefined);
  assert.equal(proposal.sections[1].content.days[0].experiences[0].pickup,undefined);
});
