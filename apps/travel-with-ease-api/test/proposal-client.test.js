import test from "node:test";
import assert from "node:assert/strict";
import { codeMac,matchesCode,readProposalClientSettings,projectProposal } from "../src/travel-plans/proposal-client.js";
import { proposalDeliveryConfig } from "../src/travel-plans/proposal-delivery.js";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
test("verification is challenge and share bound, with no plaintext persistence",()=>{
  const key=Buffer.alloc(32,7), code="001234", hash=codeMac(key,id(1),id(2),code);
  assert.equal(hash.length,64);
  assert.equal(matchesCode(key,id(1),id(2),code,hash),true);
  assert.equal(matchesCode(key,id(1),id(2),"001235",hash),false);
  assert.equal(matchesCode(key,id(1),id(3),code,hash),false);
  assert.equal(matchesCode(key,id(3),id(2),code,hash),false);
  assert.equal(matchesCode(key,id(1),id(2),code,null),false);
  for(const invalid of ["12345","1234567","00123456","ABCDEF","123 45"]) assert.equal(matchesCode(key,id(1),id(2),invalid,codeMac(key,id(1),id(2),invalid)),false);
});
test("client and delivery are switches; terms no longer come from the environment",()=>{
  assert.equal(readProposalClientSettings({}),null);
  assert.deepEqual(readProposalClientSettings({TWE_PROPOSAL_CLIENT_ENABLED:"true"}),{enabled:true});
  const env={APP_ENV:"staging",TWE_PROPOSAL_SHARING_ENABLED:"true",TWE_PROPOSAL_SHARING_SECRET:Buffer.alloc(32,7).toString("base64url"),TWE_PROPOSAL_DELIVERY_ENABLED:"true"};
  assert.throws(()=>proposalDeliveryConfig(env),/enabled client/);
  const config=proposalDeliveryConfig({...env,TWE_PROPOSAL_CLIENT_ENABLED:"true"});
  assert.equal(config.environment,"staging");
  assert.equal("terms" in config,false,"Terms are read from the published Terms page when sending");
  // Old variables, if still set, change nothing.
  assert.deepEqual(Object.keys(proposalDeliveryConfig({...env,TWE_PROPOSAL_CLIENT_ENABLED:"true",TWE_PROPOSAL_TERMS_VERSION:"v1",TWE_PROPOSAL_TERMS_TEXT:"Old"})).sort(),Object.keys(config).sort());
});
test("client projection omits hidden sections, documents, media IDs and booking references",()=>{
  const body={schemaVersion:1,trip:{title:"Trip",destination:"Accra",startDate:"2027-01-01",endDate:"2027-01-03",currency:"GHS",travellerLabel:"Private names"},cover:{layout:"classic",headline:"Trip",heroMediaId:id(1)},sections:[
    {id:id(2),type:"documents",title:"Documents",layout:"classic",visible:true,content:{items:[{id:id(3),documentId:id(4),label:"Passport",classification:"sensitive"}]}},
    {id:id(5),type:"accommodation",title:"Hotel",layout:"classic",visible:true,content:{items:[{id:id(6),name:"Hotel",location:"Accra",checkIn:"2027-01-01",checkOut:"2027-01-03",bookingReference:"PRIVATE-REF",notes:"Private notes",media:[]}]}},
    {id:id(7),type:"overview",title:"Hidden",layout:"classic",visible:false,content:{summary:"Hidden text"}},
  ],closing:{visible:true,heading:"Travel",message:"Review",mediaId:id(8)}};
  const projected=projectProposal(body), json=JSON.stringify(projected);
  assert.equal(projected.sections.length,1);
  for(const secret of ["Private names","Passport","PRIVATE-REF","Private notes","Hidden text",id(1),id(4),id(8)]) assert.ok(!json.includes(secret));
});
