import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { hasPermission } from "../auth/permissions.js";
import { TravelPlanError } from "./schema.js";

const conflict = message => new TravelPlanError(409, "conflict", message);
export const participantRosterSchema = z.object({
  expectedVersion: z.number().int().min(1).max(2147483646),
  participants: z.array(z.object({
    name: z.string().trim().min(1).max(160),
    email: z.string().trim().email().max(254).transform(value => value.toLowerCase()),
  }).strict()).min(2).max(100),
}).strict().refine(value => new Set(value.participants.map(item => item.email)).size === value.participants.length, "Each participant needs a unique email address.");

export function summarizeParticipants(rows) {
  const items = rows.map(row => ({ ...row, decision: row.decision || "pending" }));
  const accepted = items.filter(item => item.decision === "accepted").length;
  return { items, total: items.length, accepted, pending: items.filter(item => item.decision === "pending").length, declined: items.filter(item => item.decision === "declined").length, changesRequested: items.filter(item => item.decision === "changes_requested").length, allAccepted: items.length >= 2 && accepted === items.length };
}
export function assertGroupAccepted(summary) {
  if (!summary.allAccepted) throw conflict("Every group participant must accept the current approved proposal before conversion.");
}
export class ProposalParticipants {
  constructor(pool, organisationId) { Object.assign(this, { pool, organisationId }); }
  async state(client, plan) {
    if (!plan.approved_revision_id) return summarizeParticipants([]);
    const { rows } = await client.query(
      `SELECT p.id,p.name,p.email,d.decision,d.comment,d.created_at AS decided_at,s.delivery_status,s.expires_at,s.revoked_at,s.share_id,s.message_id
       FROM twe.proposal_participants p
       LEFT JOIN twe.proposal_participant_decisions d ON d.organisation_id=p.organisation_id AND d.plan_id=p.plan_id AND d.revision_id=p.revision_id AND d.participant_id=p.id
       LEFT JOIN LATERAL (SELECT delivery_status,expires_at,revoked_at,id AS share_id,client_message_id AS message_id FROM twe.proposal_shares WHERE organisation_id=p.organisation_id AND plan_id=p.plan_id AND revision_id=p.revision_id AND participant_id=p.id ORDER BY generation DESC LIMIT 1) s ON true
       WHERE p.organisation_id=$1 AND p.plan_id=$2 AND p.revision_id=$3 ORDER BY p.created_at,p.id`,
      [this.organisationId, plan.id, plan.approved_revision_id]);
    return summarizeParticipants(rows);
  }
  async lockPlan(client, reference, write = false) {
    const { rows } = await client.query("SELECT id,stage,status,version,approved_revision_id FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL " + (write ? "FOR UPDATE" : "FOR SHARE"), [this.organisationId, reference]);
    const plan = rows[0];
    if (!plan) throw new TravelPlanError(404, "not_found", "Travel plan not found.");
    if (plan.stage !== "proposal") throw conflict("Group participants belong to proposals.");
    return plan;
  }
  async get(reference) {
    return transaction(this.pool, async client => {
      const plan=await this.lockPlan(client,reference);
      const current=await this.state(client,plan);
      const history=(await client.query(`SELECT d.id,p.name,p.email,d.decision,d.comment,d.created_at AS decided_at,r.version
        FROM twe.proposal_participant_decisions d
        JOIN twe.proposal_participants p ON p.organisation_id=d.organisation_id AND p.plan_id=d.plan_id AND p.revision_id=d.revision_id AND p.id=d.participant_id
        JOIN twe.travel_plan_revisions r ON r.organisation_id=d.organisation_id AND r.plan_id=d.plan_id AND r.id=d.revision_id
        WHERE d.organisation_id=$1 AND d.plan_id=$2 AND d.revision_id IS DISTINCT FROM $3::uuid
        ORDER BY r.version DESC,d.created_at DESC,d.id LIMIT 201`,[this.organisationId,plan.id,plan.approved_revision_id])).rows;
      const previousRoster=current.total?[]:(await client.query(`SELECT p.name,p.email FROM twe.proposal_participants p
        WHERE p.organisation_id=$1 AND p.plan_id=$2 AND p.revision_id=(
          SELECT prior.revision_id FROM twe.proposal_participants prior JOIN twe.travel_plan_revisions r ON r.organisation_id=prior.organisation_id AND r.plan_id=prior.plan_id AND r.id=prior.revision_id
          WHERE prior.organisation_id=$1 AND prior.plan_id=$2 AND prior.revision_id IS DISTINCT FROM $3::uuid ORDER BY r.version DESC LIMIT 1)
        ORDER BY p.created_at,p.id LIMIT 100`,[this.organisationId,plan.id,plan.approved_revision_id])).rows;
      return {...current,status:plan.status,version:plan.version,feedbackHistory:history.slice(0,200),feedbackHistoryTruncated:history.length>200,previousRoster};
    });
  }
  async lockRoster(reference, input, actor, requestId) {
    if (!hasPermission(actor, "plans.approve", this.organisationId)) throw new TravelPlanError(403, "permission_error", "Only Owner or Superadmin can lock a group roster.");
    const value = participantRosterSchema.parse(input);
    return transaction(this.pool, async client => {
      const plan = await this.lockPlan(client, reference, true);
      if (plan.version !== value.expectedVersion || plan.status !== "approved" || !plan.approved_revision_id) throw conflict("Approve the current proposal before locking its participants.");
      const existing = await this.state(client, plan);
      if (existing.total) {
        const canonical = items => JSON.stringify(items.map(({name,email}) => ({name,email})).sort((a,b) => a.email.localeCompare(b.email)));
        if (canonical(existing.items) === canonical(value.participants)) return existing;
        throw conflict("This roster is locked. A changed roster requires a new approved revision.");
      }
      for (const item of value.participants) {
        await client.query("INSERT INTO twe.proposal_participants(id,organisation_id,plan_id,revision_id,email,name) VALUES($1,$2,$3,$4,$5,$6)", [randomUUID(),this.organisationId,plan.id,plan.approved_revision_id,item.email,item.name]);
      }
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.participants_locked",recordId:plan.id,requestId});
      return this.state(client, plan);
    });
  }
}
