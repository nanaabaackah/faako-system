import test from "node:test";
import assert from "node:assert/strict";
import { amendmentEligible, amendmentTransition, proposalAmendmentImpact } from "../src/travel-plans/amendments.js";

test("only an existing approved proposal or pack can begin an update",()=>{
  for(const [stage,status] of [["proposal","sent"],["proposal","accepted"],["proposal","declined"],["pack","delivered"],["pack","approved"]]){
    const plan={stage,status,approved_revision_id:"published"};
    assert.equal(amendmentEligible(plan),true);
    assert.equal(amendmentEligible({...plan,amendment_status:"draft"}),false);
    assert.equal(amendmentEligible({...plan,approved_revision_id:null}),false);
  }
  assert.equal(amendmentEligible({stage:"pack",status:"draft",approved_revision_id:"published"}),false);
  assert.equal(amendmentEligible({stage:"proposal",status:"archived",approved_revision_id:"published"}),false);
});

test("editor review and owner approval preserve an explicit draft approval boundary",()=>{
  const editor={canWrite:true,canReview:true};
  const owner={canWrite:true,canApprove:true};
  assert.deepEqual(amendmentTransition("draft","review",editor),{allowed:true,state:"ready_for_review"});
  assert.equal(amendmentTransition("draft","approve",editor).status,403);
  assert.equal(amendmentTransition("ready_for_review","review",editor).status,409);
  assert.deepEqual(amendmentTransition("ready_for_review","approve",owner),{allowed:true,state:"approved"});
  assert.deepEqual(amendmentTransition("draft","approve",owner),{allowed:true,state:"approved"});
  assert.deepEqual(amendmentTransition("approved","return",owner),{allowed:true,state:"draft"});
  assert.equal(amendmentTransition("ready_for_review","discard",editor).status,403);
  assert.deepEqual(amendmentTransition("draft","discard",editor),{allowed:true,state:null});
  assert.deepEqual(amendmentTransition("approved","discard",owner),{allowed:true,state:null});
  assert.equal(amendmentTransition(null,"review",editor).status,409);
  assert.deepEqual(amendmentTransition("approved","publish",owner),{allowed:true,state:null});
});

test("proposal impact requires renewed acceptance only for material commercial changes",()=>{
  const base={trip:{startDate:"2027-01-01",endDate:"2027-01-05",currency:"USD"},sections:[
    {id:"overview",type:"overview",visible:true,content:{summary:"Original"}},
    {id:"budget",type:"budget",visible:true,content:{currency:"USD",basis:"per_person",options:[{id:"one",name:"Option",lines:[{id:"line",label:"Trip",amountMinor:100}]}]}},
    {id:"included",type:"inclusions",visible:true,content:{included:["Hotel"],excluded:[]}},
  ]};
  assert.equal(proposalAmendmentImpact(base,{...base,sections:[{...base.sections[0],content:{summary:"Clearer wording"}},...base.sections.slice(1)]}).material,false);
  const changed=structuredClone(base);changed.sections[1].content.options[0].lines[0].amountMinor=120;
  assert.deepEqual(proposalAmendmentImpact(base,changed),{material:true,reasons:["pricing"]});
  assert.equal(proposalAmendmentImpact(base,{...base,trip:{...base.trip,endDate:"2027-01-06"}}).material,true);
});
