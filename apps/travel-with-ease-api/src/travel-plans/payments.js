import { z } from "zod";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { hasPermission } from "../auth/permissions.js";
import { TravelPlanError } from "./schema.js";

const maximum = 1_000_000_000_000;
const amount = z.number().int().min(0).max(maximum);
const operationId = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0,10) === value && value <= new Date().toISOString().slice(0,10);
}, "Use a valid payment date, not a future date.");
export const feeTermsSchema = z.object({
  operationId, expectedVersion: z.number().int().min(0).max(2147483646),
  currency: z.string().regex(/^[A-Z]{3}$/), feeMinor: amount, depositMinor: amount,
  reason: z.string().trim().min(1).max(500).nullable().default(null),
}).strict().refine(value => value.depositMinor <= value.feeMinor, "Deposit cannot exceed the planning fee.");
export const paymentEntrySchema = z.object({
  operationId, expectedVersion: z.number().int().min(1).max(2147483646),
  amountMinor: amount.refine(value => value > 0), receivedDate: date,
  paymentReference: z.string().trim().min(1).max(160).nullable().default(null),
  note: z.string().trim().min(1).max(500).nullable().default(null),
}).strict();
export const paymentReversalSchema = z.object({
  operationId, expectedVersion: z.number().int().min(1).max(2147483646),
  paymentId: z.string().uuid(), receivedDate: date, note: z.string().trim().min(1).max(500),
}).strict();

const conflict = message => new TravelPlanError(409,"conflict",message);
export function paymentSummary(terms, paidMinor = 0) {
  if (!Number.isSafeInteger(paidMinor) || paidMinor < 0) throw new Error("Invalid payment ledger total.");
  if (!terms) return { status: "not_configured", version: 0, currency: null, feeMinor: null, depositMinor: null, paidMinor, balanceMinor: null, depositConfirmed: false, fullyPaid: false };
  const feeMinor=Number(terms.fee_minor), depositMinor=Number(terms.deposit_minor);
  if (!Number.isSafeInteger(feeMinor) || !Number.isSafeInteger(depositMinor) || feeMinor < 0 || depositMinor < 0 || depositMinor > feeMinor) throw new Error("Invalid planning fee terms.");
  const balanceMinor=Math.max(0,feeMinor-paidMinor);
  const depositConfirmed=paidMinor>=depositMinor, fullyPaid=paidMinor>=feeMinor;
  return { status: fullyPaid?"fully_paid":depositConfirmed?"deposit_confirmed":"awaiting_deposit", version:terms.version,currency:terms.currency,feeMinor,depositMinor,paidMinor,balanceMinor,depositConfirmed,fullyPaid };
}

// Call while holding the plan row lock; ledger mutations take the same lock.
export function assertPackDeposit(plan, summary) {
  if (plan.stage === "pack" && !summary?.depositConfirmed) {
    throw conflict("Confirm the required planning deposit before continuing.");
  }
}

export function assertPackDelivery(plan, summary) {
  if (plan.stage !== "pack" || plan.status !== "approved" || !plan.approved_revision_id) {
    throw conflict("Approve the travel pack before delivery.");
  }
  if (!summary?.fullyPaid) throw conflict("Confirm the outstanding planning balance before delivery.");
}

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
    const total=await client.query("SELECT COALESCE(sum(CASE WHEN kind='payment' THEN amount_minor ELSE -amount_minor END),0)::text AS paid FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2",[this.organisationId,planId]);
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
      const {terms,summary}=await this.state(client,plan.id);
      const replay=(await client.query("SELECT version,currency,fee_minor,deposit_minor,reason FROM twe.travel_plan_fee_terms WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,value.operationId])).rows[0];
      if (replay) {
        if (replay.version!==value.expectedVersion+1 || replay.currency!==value.currency || Number(replay.fee_minor)!==value.feeMinor || Number(replay.deposit_minor)!==value.depositMinor || replay.reason!==value.reason) throw conflict("Payment request has already been used.");
        return summary;
      }
      if (summary.version!==value.expectedVersion) throw conflict("Payment terms changed. Reload before continuing.");
      if (terms && terms.currency!==value.currency) throw conflict("The planning fee currency cannot be changed after setup.");
      if (value.feeMinor<summary.paidMinor) throw conflict("Correct existing payments before reducing the fee below the amount paid.");
      await client.query("INSERT INTO twe.travel_plan_fee_terms(id,organisation_id,plan_id,version,currency,fee_minor,deposit_minor,reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[value.operationId,this.organisationId,plan.id,summary.version+1,value.currency,value.feeMinor,value.depositMinor,value.reason,actor.id]);
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.fee_terms_saved",recordId:plan.id,requestId});
      return paymentSummary({version:summary.version+1,currency:value.currency,fee_minor:value.feeMinor,deposit_minor:value.depositMinor},summary.paidMinor);
    });
  }
  async record(reference,input,actor,requestId,kind="payment") {
    this.assertManager(actor);
    if (!["payment","reversal"].includes(kind)) throw new TravelPlanError(400,"validation_error","Invalid payment action.");
    const value=(kind==="payment"?paymentEntrySchema:paymentReversalSchema).parse(input);
    return transaction(this.pool,async client=>{
      const plan=await this.lockPlan(client,reference,true);
      const {terms,summary}=await this.state(client,plan.id);
      const replay=(await client.query("SELECT kind,amount_minor,reverses_id,received_date::text,payment_reference,note FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,value.operationId])).rows[0];
      if (replay) {
        if (replay.kind!==kind || replay.received_date!==value.receivedDate || replay.note!==(value.note??null) || (kind==="payment"?(Number(replay.amount_minor)!==value.amountMinor || replay.payment_reference!==value.paymentReference):replay.reverses_id!==value.paymentId)) throw conflict("Payment request has already been used.");
        return summary;
      }
      if (!terms || summary.version!==value.expectedVersion) throw conflict("Set or reload payment terms before continuing.");
      let amountMinor=value.amountMinor;
      if (kind==="payment" && amountMinor>summary.balanceMinor) throw conflict("Payment exceeds the outstanding balance.");
      if (kind==="reversal") {
        const original=(await client.query("SELECT p.amount_minor FROM twe.travel_plan_payments p WHERE p.organisation_id=$1 AND p.plan_id=$2 AND p.id=$3 AND p.kind='payment' AND NOT EXISTS (SELECT 1 FROM twe.travel_plan_payments r WHERE r.organisation_id=p.organisation_id AND r.plan_id=p.plan_id AND r.reverses_id=p.id)",[this.organisationId,plan.id,value.paymentId])).rows[0];
        if (!original) throw conflict("Payment is unavailable or has already been reversed.");
        amountMinor=Number(original.amount_minor);
        if (amountMinor>summary.paidMinor) throw conflict("Payment history requires reconciliation.");
      }
      await client.query("INSERT INTO twe.travel_plan_payments(id,organisation_id,plan_id,terms_id,currency,kind,amount_minor,reverses_id,payment_reference,received_date,note,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",[value.operationId,this.organisationId,plan.id,terms.id,terms.currency,kind,amountMinor,value.paymentId??null,value.paymentReference??null,value.receivedDate,value.note,actor.id]);
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:kind==="payment"?"travel_plan.payment_recorded":"travel_plan.payment_reversed",recordId:plan.id,requestId});
      return paymentSummary(terms,summary.paidMinor+(kind==="payment"?amountMinor:-amountMinor));
    });
  }
}
