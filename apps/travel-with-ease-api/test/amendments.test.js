import test from "node:test";
import assert from "node:assert/strict";
import { amendmentEligible, amendmentTransition } from "../src/travel-plans/amendments.js";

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
  assert.equal(amendmentTransition("approved","publish",owner).status,409);
});
