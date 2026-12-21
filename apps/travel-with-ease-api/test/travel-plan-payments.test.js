import test from "node:test";
import assert from "node:assert/strict";
import { paymentSummary, assertPackDeposit, assertPackDelivery, feeTermsSchema, paymentEntrySchema, paymentReversalSchema, TravelPlanPayments } from "../src/travel-plans/payments.js";
import { isAllowedPortalApiRoute } from "../src/portal/proxy.js";

const id="10000000-0000-4000-8000-000000000001";
const terms={version:1,currency:"GHS",fee_minor:"200000",deposit_minor:"100000"};
test("payment summary derives deposit and balance from confirmed entries",()=>{
  assert.equal(paymentSummary(undefined).status,"not_configured");
  assert.equal(paymentSummary(terms,50000).status,"awaiting_deposit");
  assert.equal(paymentSummary(terms,100000).status,"deposit_confirmed");
  assert.equal(paymentSummary(terms,100000).balanceMinor,100000);
  assert.equal(paymentSummary(terms,200000).fullyPaid,true);
  assert.equal(paymentSummary(terms,100000).fullyPaid,false);
  assert.equal(paymentSummary({...terms,fee_minor:"0",deposit_minor:"0"}).fullyPaid,true);
  assert.throws(()=>paymentSummary(terms,-1));
});
test("payment input rejects inconsistent terms, non-integer amounts and future dates",()=>{
  const valid={operationId:id,expectedVersion:0,currency:"GHS",feeMinor:200000,depositMinor:100000,reason:"Agreed fee"};
  assert.equal(feeTermsSchema.safeParse(valid).success,true);
  assert.equal(feeTermsSchema.safeParse({...valid,depositMinor:300000}).success,false);
  const payment={operationId:id,expectedVersion:1,amountMinor:100000,receivedDate:"2025-01-01"};
  assert.equal(paymentEntrySchema.safeParse(payment).success,true);
  assert.equal(paymentEntrySchema.safeParse({...payment,amountMinor:1.1}).success,false);
  assert.equal(paymentEntrySchema.safeParse({...payment,receivedDate:"2099-01-01"}).success,false);
  assert.equal(paymentReversalSchema.safeParse({operationId:id,expectedVersion:1,paymentId:id,receivedDate:"2025-01-01",note:""}).success,false);
});
test("payment mutations reject editors and cross-tenant actors",async()=>{
  const repository=new TravelPlanPayments({},"tenant");
  for(const actor of [{id,role:"editor",organisationId:"tenant"},{id,role:"owner",organisationId:"other"}]){
    await assert.rejects(repository.setTerms("TP-ABCDEF123456",{},actor,"test"),{status:403});
    await assert.rejects(repository.record("TP-ABCDEF123456",{},actor,"test"),{status:403});
  }
});
test("portal permits only explicit payment route shapes",()=>{
  for(const [method,suffix] of [["GET","payments"],["POST","payment-terms"],["POST","payments"],["POST","payment-reversals"]]) assert.equal(isAllowedPortalApiRoute(method,"/api/agent/travel-plans/TP-ABCDEF123456/"+suffix),true);
  assert.equal(isAllowedPortalApiRoute("DELETE","/api/agent/travel-plans/TP-ABCDEF123456/payments"),false);
});

test("pack planning requires confirmed deposit, not full payment; proposal approval is unaffected",()=>{
  const pack={stage:"pack",status:"draft"};
  assert.doesNotThrow(()=>assertPackDeposit({stage:"proposal"},undefined));
  assert.throws(()=>assertPackDeposit(pack,paymentSummary(undefined)),{status:409});
  assert.throws(()=>assertPackDeposit(pack,paymentSummary(terms,99999)),{status:409});
  assert.doesNotThrow(()=>assertPackDeposit(pack,paymentSummary(terms,100000)));
  assert.throws(()=>assertPackDeposit(pack,paymentSummary(terms,0)),{status:409});
});
test("pack delivery policy requires approval, an approved revision and zero confirmed balance",()=>{
  const pack={stage:"pack",status:"approved",approved_revision_id:id};
  const paid=paymentSummary(terms,200000);
  assert.doesNotThrow(()=>assertPackDelivery(pack,paid));
  for(const plan of [{...pack,status:"draft"},{...pack,stage:"proposal"},{...pack,approved_revision_id:null}]) assert.throws(()=>assertPackDelivery(plan,paid),{status:409});
  for(const summary of [paymentSummary(undefined),paymentSummary(terms,100000),paymentSummary(terms,199999)]) assert.throws(()=>assertPackDelivery(pack,summary),{status:409});
});

test("payment terms need no reason, but a reversal still does",()=>{
  const id="10000000-0000-4000-8000-000000000001";
  assert.equal(feeTermsSchema.parse({operationId:id,expectedVersion:0,currency:"GHS",feeMinor:200000,depositMinor:100000}).reason,null);
  assert.equal(paymentReversalSchema.safeParse({operationId:id,expectedVersion:1,paymentId:id,receivedDate:"2026-01-01"}).success,false);
});
