import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paymentSummary, assertPackDeposit, assertPackDelivery, assertFeeTerms, feeTermsSchema, ledgerAmountSql, ledgerChange, paymentEntrySchema, paymentRefundSchema, paymentReversalSchema, TravelPlanPayments } from "../src/travel-plans/payments.js";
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
    await assert.rejects(repository.record("TP-ABCDEF123456",{},actor,"test","refund"),{status:403});
  }
});
test("portal permits only explicit payment route shapes",()=>{
  for(const [method,suffix] of [["GET","payments"],["POST","payment-terms"],["POST","payments"],["POST","payment-reversals"],["POST","payment-refunds"]]) assert.equal(isAllowedPortalApiRoute(method,"/api/agent/travel-plans/TP-ABCDEF123456/"+suffix),true);
  assert.equal(isAllowedPortalApiRoute("DELETE","/api/agent/travel-plans/TP-ABCDEF123456/payments"),false);
  assert.equal(isAllowedPortalApiRoute("GET","/api/agent/travel-plans/TP-ABCDEF123456/payment-refunds"),false);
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

test("an overpayment shows as credit; raising the fee uses it up, lowering it below paid creates it",()=>{
  const over=paymentSummary(terms,230000);
  assert.deepEqual([over.status,over.balanceMinor,over.overpaidMinor,over.fullyPaid,over.depositConfirmed],["overpaid",0,30000,true,true]);
  assert.equal(paymentSummary(terms,200000).overpaidMinor,0);
  assert.equal(paymentSummary(terms,200000).status,"fully_paid");
  assert.equal(paymentSummary(undefined).overpaidMinor,null);
  const raised=paymentSummary({...terms,fee_minor:"250000"},230000);
  assert.deepEqual([raised.status,raised.overpaidMinor,raised.balanceMinor],["deposit_confirmed",0,20000]);
  assert.deepEqual([paymentSummary({...terms,fee_minor:"220000"},230000).overpaidMinor,paymentSummary({...terms,fee_minor:"220000"},230000).status],[10000,"overpaid"]);
  // An overpaid pack can still be delivered.
  assert.doesNotThrow(()=>assertPackDelivery({stage:"pack",status:"approved",approved_revision_id:id},over));
});

test("a payment above the balance needs a confirmation and a note; refunds never exceed the credit",()=>{
  const due=paymentSummary(terms,150000), over=paymentSummary(terms,230000);
  assert.equal(ledgerChange("payment",{amountMinor:50000},due),50000);
  for(const value of [{amountMinor:60000},{amountMinor:60000,confirmOverpayment:true},{amountMinor:60000,note:"Extra"}])
    assert.throws(()=>ledgerChange("payment",value,due),{status:409,message:/Confirm the overpayment and add a note/});
  assert.equal(ledgerChange("payment",{amountMinor:60000,confirmOverpayment:true,note:"Extra"},due),60000,"the full amount is recorded");
  assert.equal(ledgerChange("refund",{amountMinor:30000},over),-30000);
  assert.throws(()=>ledgerChange("refund",{amountMinor:30001},over),{status:409,message:/unresolved credit/});
  assert.throws(()=>ledgerChange("refund",{amountMinor:1},due),{status:409});
  assert.throws(()=>ledgerChange("reversal",{},due,null),{status:409});
  assert.equal(ledgerChange("reversal",{},due,{amountMinor:150000}),-150000);
  assert.equal(ledgerChange("reversal",{},due,{kind:"payment",amountMinor:150000}),-150000);
  assert.equal(ledgerChange("reversal",{},due,{kind:"refund",amountMinor:30000}),30000,"reversing a refund gives the credit back");
  assert.throws(()=>ledgerChange("credit",{},due),{status:400});
});

test("lowering the fee below the amount paid needs a confirmation and a reason",()=>{
  const paid=paymentSummary(terms,200000);
  assert.doesNotThrow(()=>assertFeeTerms({feeMinor:200000},paid));
  for(const value of [{feeMinor:150000},{feeMinor:150000,confirmOverpayment:true},{feeMinor:150000,reason:"Discount"}]) assert.throws(()=>assertFeeTerms(value,paid),{status:409});
  assert.doesNotThrow(()=>assertFeeTerms({feeMinor:150000,confirmOverpayment:true,reason:"Discount"},paid));
  assert.equal(feeTermsSchema.parse({operationId:id,expectedVersion:1,currency:"GHS",feeMinor:1,depositMinor:0}).confirmOverpayment,false);
});

test("refunds require a reference, date and note; old clients' payment bodies still parse",()=>{
  const refund={operationId:id,expectedVersion:1,amountMinor:100,receivedDate:"2026-01-01",paymentReference:"MOMO-1",note:"Refunded"};
  assert.equal(paymentRefundSchema.safeParse(refund).success,true);
  for(const key of ["paymentReference","note","receivedDate"]){const rest={...refund};delete rest[key];assert.equal(paymentRefundSchema.safeParse(rest).success,false,key);}
  assert.equal(paymentRefundSchema.safeParse({...refund,paymentReference:"  "}).success,false);
  assert.equal(paymentRefundSchema.safeParse({...refund,receivedDate:"2099-01-01"}).success,false);
  assert.equal(paymentRefundSchema.safeParse({...refund,amountMinor:0}).success,false);
  assert.equal(paymentRefundSchema.safeParse({...refund,paymentId:id}).success,false,"strict");
  assert.equal(paymentEntrySchema.parse({operationId:id,expectedVersion:1,amountMinor:100,receivedDate:"2026-01-01"}).confirmOverpayment,false);
});

test("net paid names every ledger kind explicitly and nothing logs amounts",()=>{
  const sql=ledgerAmountSql("pp");
  for(const kind of ["payment","reversal","refund","refund_reversal"]) assert.match(sql,new RegExp("WHEN '"+kind+"' THEN"));
  assert.match(sql,/WHEN 'refund_reversal' THEN pp\.amount_minor END/,"a refund reversal adds back to net paid");
  assert.doesNotMatch(sql,/ELSE/);
  for(const file of ["../src/travel-plans/payments.js","../src/travel-plans/payment-rules.js","../src/travel-plans/repository.js"]){
    const source=readFileSync(new URL(file,import.meta.url),"utf8");
    assert.doesNotMatch(source,/ELSE -(pp\.)?amount_minor/,file);
  }
  for(const file of ["../src/travel-plans/payments.js","../src/travel-plans/payment-rules.js"]) assert.doesNotMatch(readFileSync(new URL(file,import.meta.url),"utf8"),/console\.|logger\./,file);
  const migration=readFileSync(new URL("../db/migrations/049_payment_refunds_and_reference_guard.sql",import.meta.url),"utf8");
  assert.doesNotMatch(migration,/\bDROP (TABLE|COLUMN|TRIGGER|FUNCTION|INDEX)\b/i,"additive only");
  assert.match(migration,/CHECK \(kind IN \('payment','reversal','refund'\)\)/);
});

test("refund reversals are additive, linked to a refund, audited and use the refund approver",()=>{
  const migration=readFileSync(new URL("../db/migrations/051_refund_reversals.sql",import.meta.url),"utf8");
  assert.doesNotMatch(migration,/\bDROP (TABLE|COLUMN|TRIGGER|FUNCTION|INDEX)\b/i,"additive only");
  assert.match(migration,/CHECK \(kind IN \('payment','reversal','refund','refund_reversal'\)\)/);
  assert.match(migration,/IF pg_catalog\.cardinality\(found\) IS DISTINCT FROM 1 THEN\s*RAISE EXCEPTION/,"drops only the one unnamed link check");
  assert.match(migration,/CHECK \(\(kind IN \('reversal','refund_reversal'\)\) = \(reverses_id IS NOT NULL\)\)/);
  assert.match(migration,/p\.kind = 'refund' AND p\.currency = NEW\.currency\s*AND p\.amount_minor = NEW\.amount_minor/);
  const service=readFileSync(new URL("../src/travel-plans/payments.js",import.meta.url),"utf8");
  assert.match(service,/if \(original\?\.kind==="refund"\) this\.assertRefundApprover\(actor\);/);
  assert.match(service,/action:auditActions\[overpayment\?"overpayment":stored\]/);
});
