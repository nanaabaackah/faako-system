import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { enqueueReviewNotification } from "../notifications/review-notifications.js";
import { ProposalParticipants } from "./participants.js";
import { linkUnavailable, openProposalShare } from "./proposal-access.js";
import { TravelPlanError, travelPlanBodySchema } from "./schema.js";

const unavailable = reason => linkUnavailable("Proposal link is unavailable.",reason);
const conflict = message => new TravelPlanError(409,"conflict",message);
const decisionSchema = z.object({
  decision: z.enum(["accepted","declined","changes_requested"]),
  selectedOptionId: z.string().uuid().nullable().default(null),
  comment: z.string().trim().max(2000).nullable().default(null),
  termsVersion: z.string().trim().min(1).max(80),
}).strict().refine(value => value.decision === "accepted" || value.selectedOptionId === null, "Only an acceptance can select a pricing option.");

export function validateProposalDecision(input, body, termsVersion) {
  const value = decisionSchema.parse(input);
  if (!termsVersion || value.termsVersion !== termsVersion) throw conflict("Review the current terms before submitting your decision.");
  if (value.selectedOptionId && !body.sections.some(section => section.visible && section.type === "budget" && section.content.options.some(option => option.id === value.selectedOptionId)))
    throw conflict("Choose an option from this proposal.");
  return value;
}

// Deliberately not mounted on a public route. The caller must supply the
// independently verified recipient proof, not merely a valid emailed link.
export class ProposalDecisions {
  constructor(pool, organisationId, environment, capabilities, termsVersion) {
    Object.assign(this,{pool,organisationId,environment,capabilities,termsVersion});
  }
  async decide(link, verifiedRecipient, input, requestId) {
    return transaction(this.pool,async client => {
      // All roster, conversion and future share mutations use plan-first locking.
      const { plan, share } = await openProposalShare(client,this,link,verifiedRecipient ?? "");
      const revision = (await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
      if (!revision) throw unavailable("revision");
      const terms=(await client.query("SELECT terms_version FROM twe.proposal_terms_snapshots WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3",[this.organisationId,plan.id,share.revision_id])).rows[0];
      if (!terms || terms.terms_version!==this.termsVersion) throw unavailable("terms");
      const value = validateProposalDecision(input,travelPlanBodySchema.parse(revision.body),terms.terms_version);
      const previous = (await client.query("SELECT decision,selected_option_id,terms_version,comment,created_at FROM twe.proposal_participant_decisions WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3 AND participant_id=$4",[this.organisationId,plan.id,share.revision_id,share.participant_id])).rows[0];
      if (previous) {
        if (previous.decision !== value.decision || previous.selected_option_id !== value.selectedOptionId || previous.terms_version !== value.termsVersion || previous.comment !== value.comment) throw conflict("Your decision has already been recorded for this revision.");
        return {decision:previous.decision,decidedAt:previous.created_at};
      }
      if (!["approved","sent","viewed"].includes(plan.status)) throw conflict("This proposal is no longer accepting decisions.");
      const inserted = (await client.query("INSERT INTO twe.proposal_participant_decisions(id,organisation_id,plan_id,revision_id,participant_id,decision,selected_option_id,terms_version,comment) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING created_at",[randomUUID(),this.organisationId,plan.id,share.revision_id,share.participant_id,value.decision,value.selectedOptionId,value.termsVersion,value.comment])).rows[0];
      const summary = await new ProposalParticipants(this.pool,this.organisationId).state(client,plan);
      const status = summary.allAccepted ? "accepted" : summary.pending === 0 ? "declined" : "viewed";
      if (status !== plan.status) await client.query("UPDATE twe.travel_plans SET status=$3,updated_at=now() WHERE organisation_id=$1 AND id=$2",[this.organisationId,plan.id,status]);
      // The immutable decision identifies the participant. Do not attribute
      // a client decision to a staff user or include their contact/token in logs.
      await appendAudit(client,{organisationId:this.organisationId,action:"travel_plan.participant_decision_recorded",recordId:share.participant_id,requestId});
      // Queued with the decision, so a recorded response always notifies once.
      await enqueueReviewNotification(client,{organisationId:this.organisationId,recordType:"travel_plan",recordId:plan.id,eventType:"client_"+value.decision});
      return {decision:value.decision,decidedAt:inserted.created_at};
    });
  }
}
