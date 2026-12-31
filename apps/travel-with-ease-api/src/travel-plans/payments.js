import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { hasPermission } from "../auth/permissions.js";
import { TravelPlanError } from "./schema.js";
import { assertTripOpen } from "./lifecycle.js";
import { LEDGER_KINDS, REFERENCE_GUARD, REVERSIBLE, STORED_KINDS, assertFeeTerms, auditActions, conflict, duplicateReferenceMessage, feeTermsSchema, isOverpayment, ledgerAmountSql, ledgerChange, ledgerSchemas, paymentSummary } from "./payment-rules.js";

export { LEDGER_KINDS, REFERENCE_GUARD, assertFeeTerms, assertPackDelivery, assertPackDeposit, duplicateReferenceMessage, feeTermsSchema, isOverpayment, ledgerAmountSql, ledgerChange, paymentEntrySchema, paymentRefundSchema, paymentReversalSchema, paymentSummary } from "./payment-rules.js";

export class TravelPlanPayments {
  constructor(pool,organisationId) { Object.assign(this,{pool,organisationId}); }
  async lockPlan(client,reference,write=false) {
    const {rows}=await client.query("SELECT id,stage,status FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL "+(write?"FOR UPDATE":"FOR SHARE"),[this.organisationId,reference]);
    if (!rows[0]) throw new TravelPlanError(404,"not_found","Travel plan not found.");
    if (rows[0].stage!=="pack") throw conflict("Payment tracking is available for travel packs.");
    return rows[0];
  }
  async state(client,planId) {
    const {rows}=await client.query("SELECT id,version,currency,fee_minor,deposit_minor FROM twe.travel_plan_fee_terms WHERE organisation_id=$1 AND plan_id=$2 ORDER BY version DESC LIMIT 1",[this.organisationId,planId]);
    const total=await client.query(`SELECT COALESCE(sum(${ledgerAmountSql()}),0)::text AS paid, count(*) FILTER (WHERE NOT (kind = ANY($3::text[])))::int AS unknown FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2`,[this.organisationId,planId,STORED_KINDS]);
    if (total.rows[0].unknown) throw new Error("Payment ledger contains an unknown entry kind.");
    return {terms:rows[0],summary:paymentSummary(rows[0],Number(total.rows[0].paid))};
  }
  async get(reference,{limit=50,offset=0}={}) {
    return transaction(this.pool,async client=>{
      const plan=await this.lockPlan(client,reference);
      const {summary}=await this.state(client,plan.id);
      const {rows}=await client.query("SELECT p.id,p.kind,p.amount_minor::text,p.currency,p.reverses_id,p.payment_reference,p.received_date::text,p.note,p.recorded_by,p.created_at,EXISTS (SELECT 1 FROM twe.travel_plan_payments r WHERE r.organisation_id=p.organisation_id AND r.plan_id=p.plan_id AND r.reverses_id=p.id) AS reversed FROM twe.travel_plan_payments p WHERE p.organisation_id=$1 AND p.plan_id=$2 ORDER BY p.created_at DESC,p.id DESC LIMIT $3 OFFSET $4",[this.organisationId,plan.id,limit+1,offset]);
      return { ...summary,history:rows.slice(0,limit).map(row=>({...row,amount_minor:Number(row.amount_minor)})),hasMore:rows.length>limit };
    });
  }
  assertManager(actor) {
    if (!hasPermission(actor,"plans.approve",this.organisationId)) throw new TravelPlanError(403,"permission_error","Payment confirmation requires Owner or Superadmin.");
  }
  async setTerms(reference,input,actor,requestId) {
    this.assertManager(actor);
    const value=feeTermsSchema.parse(input);
    return transaction(this.pool,async client=>{
      const plan=await this.lockPlan(client,reference,true);
      await assertTripOpen(client,this.organisationId,plan.id);
      const {terms,summary}=await this.state(client,plan.id);
      const replay=(await client.query("SELECT version,currency,fee_minor,deposit_minor,reason FROM twe.travel_plan_fee_terms WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,value.operationId])).rows[0];
      if (replay) {
        if (replay.version!==value.expectedVersion+1 || replay.currency!==value.currency || Number(replay.fee_minor)!==value.feeMinor || Number(replay.deposit_minor)!==value.depositMinor || replay.reason!==value.reason) throw conflict("Payment request has already been used.");
        return summary;
      }
      if (summary.version!==value.expectedVersion) throw conflict("Payment terms changed. Reload before continuing.");
      if (terms && terms.currency!==value.currency) throw conflict("The planning fee currency cannot be changed after setup.");
      assertFeeTerms(value,summary);
      await client.query("INSERT INTO twe.travel_plan_fee_terms(id,organisation_id,plan_id,version,currency,fee_minor,deposit_minor,reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[value.operationId,this.organisationId,plan.id,summary.version+1,value.currency,value.feeMinor,value.depositMinor,value.reason,actor.id]);
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.fee_terms_saved",recordId:plan.id,requestId});
      if (value.feeMinor<summary.paidMinor) await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.fee_reduced_below_paid",recordId:plan.id,requestId});
      return paymentSummary({version:summary.version+1,currency:value.currency,fee_minor:value.feeMinor,deposit_minor:value.depositMinor},summary.paidMinor);
    });
  }
  // A second approver for refunds would plug in here: record the refund as a
  // pending request (its own table, keyed by operationId), and insert the
  // ledger row only when a different Owner or Superadmin approves it. Today a
  // single Owner or Superadmin (plans.approve) records refunds directly.
  assertRefundApprover(actor) { this.assertManager(actor); }
  async record(reference,input,actor,requestId,kind="payment") {
    this.assertManager(actor);
    if (!LEDGER_KINDS.includes(kind)) throw new TravelPlanError(400,"validation_error","Invalid payment action.");
    if (kind==="refund") this.assertRefundApprover(actor);
    const value=ledgerSchemas[kind].parse(input);
    return transaction(this.pool,async client=>{
      const plan=await this.lockPlan(client,reference,true);
      const {terms,summary}=await this.state(client,plan.id);
      const replay=(await client.query("SELECT kind,amount_minor,reverses_id,received_date::text,payment_reference,note FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,value.operationId])).rows[0];
      if (replay) {
        const sameKind=kind==="reversal"?Object.values(REVERSIBLE).includes(replay.kind):replay.kind===kind;
        const same=sameKind && replay.received_date===value.receivedDate && replay.note===(value.note??null)
          && (kind==="reversal"?replay.reverses_id===value.paymentId:Number(replay.amount_minor)===value.amountMinor && replay.payment_reference===value.paymentReference);
        if (!same) throw conflict("Payment request has already been used.");
        return summary;
      }
      if (!terms || summary.version!==value.expectedVersion) throw conflict("Set or reload payment terms before continuing.");
      let original=null;
      if (kind==="reversal") {
        const row=(await client.query("SELECT p.kind,p.amount_minor FROM twe.travel_plan_payments p WHERE p.organisation_id=$1 AND p.plan_id=$2 AND p.id=$3 AND p.kind = ANY($4::text[]) AND NOT EXISTS (SELECT 1 FROM twe.travel_plan_payments r WHERE r.organisation_id=p.organisation_id AND r.plan_id=p.plan_id AND r.reverses_id=p.id)",[this.organisationId,plan.id,value.paymentId,Object.keys(REVERSIBLE)])).rows[0];
        original=row?{kind:row.kind,amountMinor:Number(row.amount_minor)}:null;
        // Undoing a refund follows the refund approver rule.
        if (original?.kind==="refund") this.assertRefundApprover(actor);
      }
      const change=ledgerChange(kind,value,summary,original);
      const overpayment=isOverpayment(kind,value,summary);
      const stored=original?REVERSIBLE[original.kind]:kind;
      try {
        await client.query("INSERT INTO twe.travel_plan_payments(id,organisation_id,plan_id,terms_id,currency,kind,amount_minor,reverses_id,payment_reference,received_date,note,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",[value.operationId,this.organisationId,plan.id,terms.id,terms.currency,stored,Math.abs(change),value.paymentId??null,value.paymentReference??null,value.receivedDate,value.note,actor.id]);
      } catch (error) {
        if (error?.code==="23505" && error.constraint===REFERENCE_GUARD) throw conflict(duplicateReferenceMessage);
        throw error;
      }
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:auditActions[overpayment?"overpayment":stored],recordId:plan.id,requestId});
      return paymentSummary(terms,summary.paidMinor+change);
    });
  }
}
