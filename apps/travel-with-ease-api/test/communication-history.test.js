import test from "node:test";
import assert from "node:assert/strict";
import {communicationScope,historyQuery} from "../src/notifications/communication-routes.js";
const org="10000000-0000-4000-8000-000000000001",id="10000000-0000-4000-8000-000000000002";
const actor={id,organisationId:org,role:"editor"};
test("central history restricted to management, record history scoped to existing permission",()=>{
 assert.equal(communicationScope({},actor,org,"staging"),null);
 const plan=communicationScope({reference:"TP-ABCDEF123456"},actor,org,"staging");
 assert.deepEqual(plan.values,[org,"staging","TP-ABCDEF123456"]);
 assert.match(plan.clauses.join(" "),/p.organisation_id=m.organisation_id/);
 const enquiry=communicationScope({type:"enquiry",recordId:id},actor,org,"staging");
 assert.match(enquiry.clauses.join(" "),/questionnaire_assignments/);
 assert.equal(communicationScope({type:"staff_access",recordId:id},actor,org,"staging"),null);
 assert.ok(communicationScope({}, {...actor,role:"owner"},org,"staging"));
 assert.equal(communicationScope({}, {...actor,role:"owner",organisationId:"other"},org,"staging"),null);
 assert.equal(historyQuery.safeParse({limit:1000}).success,false);
});
